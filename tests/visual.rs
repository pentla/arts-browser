use image::{Rgb, RgbImage};
use std::fs;
use std::path::PathBuf;
use std::process::{self, Command};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

struct RenderDirectory(PathBuf);

impl Drop for RenderDirectory {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

impl RenderDirectory {
    fn new() -> Self {
        static SEQUENCE: AtomicUsize = AtomicUsize::new(0);
        let sequence = SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let timestamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
        let directory = std::env::temp_dir().join(format!(
            "arts-browser-{}-{}-{}",
            process::id(),
            timestamp.as_nanos(),
            sequence
        ));
        fs::create_dir(&directory).unwrap();
        Self(directory)
    }
}

fn render(html: &str, css: &str) -> RgbImage {
    render_with_args(html, css, &[])
}

fn render_with_args(html: &str, css: &str, args: &[&str]) -> RgbImage {
    render_with_files(html, css, args, &[])
}

fn render_with_files(html: &str, css: &str, args: &[&str], files: &[(&str, &str)]) -> RgbImage {
    let directory = RenderDirectory::new();
    for (filename, source) in files {
        fs::write(directory.0.join(filename), source).unwrap();
    }
    fs::write(directory.0.join("input.html"), html).unwrap();
    fs::write(directory.0.join("input.css"), css).unwrap();

    let result = Command::new(env!("CARGO_BIN_EXE_parser"))
        .current_dir(&directory.0)
        .args(&[
            "--html",
            "input.html",
            "--css",
            "input.css",
            "--output",
            "render.png",
        ])
        .args(args)
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "renderer failed: {}\n{}",
        String::from_utf8_lossy(&result.stdout),
        String::from_utf8_lossy(&result.stderr)
    );
    image::open(directory.0.join("render.png"))
        .unwrap()
        .to_rgb8()
}

fn render_references(html: &str, css: &str) -> Vec<(&'static str, RgbImage)> {
    let mut images = vec![("arts-browser", render(html, css))];
    if let Some(chrome) = std::env::var_os("ARTS_BROWSER_CHROME") {
        let directory = RenderDirectory::new();
        let input = directory.0.join("reference.html");
        let screenshot = directory.0.join("chrome.png");
        fs::write(
            directory.0.join("Roboto-Regular.ttf"),
            include_bytes!("../resources/Roboto-Regular.ttf"),
        )
        .unwrap();
        fs::write(
            &input,
            format!(
                "<!doctype html><meta charset=utf-8><style>
                 @font-face {{ font-family: Fixture; src: url(Roboto-Regular.ttf); }}
                 body {{ margin: 0; font-family: Fixture, sans-serif; }}
                 p {{ margin: 0; }}
                 {}
                 </style>{}",
                css, html
            ),
        )
        .unwrap();

        let result = Command::new(chrome)
            .args(&[
                "--headless",
                "--no-first-run",
                "--disable-background-networking",
                "--force-device-scale-factor=1",
                "--window-size=800,600",
                "--virtual-time-budget=3000",
            ])
            .arg(format!(
                "--user-data-dir={}",
                directory.0.join("profile").display()
            ))
            .arg(format!("--screenshot={}", screenshot.display()))
            .arg(&input)
            .output()
            .expect("could not launch ARTS_BROWSER_CHROME");
        assert!(
            result.status.success(),
            "Chrome failed: {}\n{}",
            result.status,
            String::from_utf8_lossy(&result.stderr)
        );
        images.push(("Chrome", image::open(screenshot).unwrap().to_rgb8()));
    }
    images
}

#[test]
fn fixed_width_block_has_equal_auto_margins() {
    let image = render(
        r#"<div class="parent"><div class="child"></div></div>"#,
        ".parent { display: block; height: 40px; background-color: #00ff00; }
         .child { display: block; width: 200px; height: 20px; margin: auto; background-color: #ff0000; }",
    );
    assert_eq!(image.dimensions(), (800, 600));

    for (x, y, expected) in [
        (299, 10, [0, 255, 0]),
        (300, 10, [255, 0, 0]),
        (499, 10, [255, 0, 0]),
        (500, 10, [0, 255, 0]),
        (400, 20, [0, 255, 0]),
        (400, 40, [255, 255, 255]),
    ]
    .iter()
    {
        assert_eq!(
            image.get_pixel(*x, *y),
            &Rgb(*expected),
            "pixel ({}, {})",
            x,
            y
        );
    }
}

#[test]
fn inherited_text_color_is_composited_over_the_block_background() {
    let css = "div { display: block; height: 96px; background-color: #0000ff; color: #ff0000;";
    let large = render("<div>M</div>", &format!("{} font-size: 64px; }}", css));
    let small = render("<div>M</div>", &format!("{} font-size: 16px; }}", css));

    let ink_count = |image: &RgbImage| {
        image
            .pixels()
            .filter(|pixel| pixel.0[0] > 0 && pixel.0[2] < 255)
            .count()
    };
    assert_eq!(large.get_pixel(100, 10), &Rgb([0, 0, 255]));
    assert!(ink_count(&small) > 0, "small glyph has no red ink");
    assert!(
        ink_count(&large) > 4 * ink_count(&small),
        "font-size did not enlarge the glyph"
    );
}

#[test]
fn border_and_side_padding_offset_the_child() {
    let image = render(
        r#"<div class="frame"><div class="inside"></div></div>"#,
        ".frame { display: block; width: 40px; height: 30px;
                  border-width: 2px; border-left-width: 3px; border-top-width: 4px;
                  border-color: #0000ff; padding-left: 7px; padding-top: 6px;
                  background-color: #00ff00; }
         .inside { display: block; width: 10px; height: 10px; background-color: #ff0000; }",
    );

    for (x, y, expected) in [
        (2, 10, [0, 0, 255]),
        (3, 10, [0, 255, 0]),
        (10, 3, [0, 0, 255]),
        (10, 4, [0, 255, 0]),
        (9, 10, [0, 255, 0]),
        (10, 9, [0, 255, 0]),
        (10, 10, [255, 0, 0]),
        (19, 19, [255, 0, 0]),
        (20, 19, [0, 255, 0]),
        (30, 40, [0, 0, 255]),
        (30, 42, [255, 255, 255]),
    ]
    .iter()
    {
        assert_eq!(
            image.get_pixel(*x, *y),
            &Rgb(*expected),
            "pixel ({}, {})",
            x,
            y
        );
    }
}

#[test]
fn compound_selectors_match_whole_class_names() {
    let image = render(
        r#"<div><div class="card selected"></div><div class="card unselected"></div></div>"#,
        "div { display: block; }
         .card { height: 10px; background-color: #0000ff; }
         div.card.selected { background-color: #ff0000; }",
    );
    assert_eq!(image.get_pixel(5, 5), &Rgb([255, 0, 0]));
    assert_eq!(image.get_pixel(5, 15), &Rgb([0, 0, 255]));
}

#[test]
fn percentage_border_box_honors_width_limits_and_cascade() {
    let image = render(
        r#"<div class="frame"><div class="card"><div class="marker"></div></div></div>"#,
        ".frame { display: block; height: 50px; background-color: #0000ff; }
         .card { display: block; width: 50%; min-width: 200px; max-width: 300px;
                 box-sizing: border-box; height: 20px; border-width: 5px;
                 border-color: #ff0000; padding-left: 99px; padding: 10px;
                 margin: auto; background-color: #00ff00; }
         .marker { display: block; width: 5px; height: 5px; background-color: #ffffff; }",
    );
    assert_eq!(image.get_pixel(249, 10), &Rgb([0, 0, 255]));
    assert_eq!(image.get_pixel(250, 10), &Rgb([255, 0, 0]));
    assert_eq!(image.get_pixel(255, 10), &Rgb([0, 255, 0]));
    assert_eq!(image.get_pixel(265, 15), &Rgb([255, 255, 255]));
    assert_eq!(image.get_pixel(549, 10), &Rgb([255, 0, 0]));
    assert_eq!(image.get_pixel(550, 10), &Rgb([0, 0, 255]));
}

#[test]
fn mixed_inline_text_wraps_and_keeps_its_inherited_line_height() {
    for (engine, image) in render_references(
        r#"<p><span>MMMM</span> <a>MMMM</a></p>"#,
        "p { width: 65px; font-size: 16px; line-height: 28px; color: #ff0000; }
         a { color: #0000ff; }",
    ) {
        let has_ink = |start: u32, end: u32, channel: usize| {
            (start..end).any(|y| {
                (0..65).any(|x| {
                    let pixel = image.get_pixel(x, y).0;
                    pixel[channel] > 200 && pixel[1] < 64 && pixel[2 - channel] < 64
                })
            })
        };
        assert!(has_ink(0, 28, 0), "{}: first line has no red text", engine);
        assert!(
            has_ink(28, 56, 2),
            "{}: second line has no blue text",
            engine
        );
        assert!(
            !has_ink(0, 28, 2),
            "{}: link should wrap onto the second line",
            engine
        );
    }
}

#[test]
fn flex_items_grow_and_shrink_around_a_fixed_gap() {
    let html = r#"<div class="row"><div class="first"></div><div class="second"></div></div>"#;
    let css = ".row { display: flex; gap: 10px; background-color: #0000ff; }
               .first { width: 40px; height: 20px; flex-grow: 1; background-color: #ff0000; }
               .second { width: 40px; height: 20px; flex-grow: 3; background-color: #00ff00; }";
    let cases: &[(u32, &[(u32, [u8; 3])])] = &[
        (
            130,
            &[
                (49, [255, 0, 0]),
                (50, [0, 0, 255]),
                (59, [0, 0, 255]),
                (60, [0, 255, 0]),
                (130, [255, 255, 255]),
            ],
        ),
        (
            70,
            &[
                (29, [255, 0, 0]),
                (30, [0, 0, 255]),
                (40, [0, 255, 0]),
                (70, [255, 255, 255]),
            ],
        ),
    ];
    for &(width, expected) in cases {
        let css = format!("{} .row {{ width: {}px; }}", css, width);
        for (engine, image) in render_references(html, &css) {
            for &(x, expected) in expected {
                assert_eq!(
                    image.get_pixel(x, 10),
                    &Rgb(expected),
                    "{}: width {}, x {}",
                    engine,
                    width,
                    x
                );
            }
        }
    }
}

#[test]
fn positioned_badge_paints_above_flow_and_is_clipped() {
    for (engine, image) in render_references(
        r#"<div class="panel"><div class="badge"></div><div class="flow"></div></div>"#,
        ".panel { position: relative; left: 10px; top: 5px; width: 60px; height: 40px;
                  overflow: hidden; background-color: #0000ff; }
         .flow { height: 10px; background-color: #00ff00; }
         .badge { position: absolute; top: 0; right: -5px; width: 20px;
                  height: 20px; background-color: #ff0000; }",
    ) {
        assert_eq!(image.get_pixel(9, 6), &Rgb([255, 255, 255]));
        assert_eq!(image.get_pixel(54, 6), &Rgb([0, 255, 0]));
        assert_eq!(image.get_pixel(55, 6), &Rgb([255, 0, 0]));
        assert_eq!(image.get_pixel(69, 6), &Rgb([255, 0, 0]));
        assert_eq!(image.get_pixel(70, 6), &Rgb([255, 255, 255]));
        assert_eq!(image.get_pixel(20, 15), &Rgb([0, 0, 255]), "{}", engine);
    }
}

#[test]
fn javascript_dom_mutation_is_visible_in_the_cli_png() {
    let css = "p { color: #ff0000; font-size: 32px; }";
    let changed = render(
        r#"<div><p id="target">Before</p><script>
        function makeCounter(start) {
            let count = start;
            function increment(step) {
                count = count + step;
                return count;
            }
            return increment;
        }
        const counter = makeCounter(0);
        counter(1);
        document.getElementById("target").textContent = "After " + counter(2);
        </script></div>"#,
        css,
    );
    let expected = render(r#"<div><p id="target">After 3</p></div>"#, css);
    let before = render(r#"<div><p id="target">Before</p></div>"#, css);
    assert_ne!(before.as_raw(), expected.as_raw());
    assert!(
        changed.as_raw() == expected.as_raw(),
        "DOM mutation did not reach the PNG"
    );
}

#[test]
fn click_runs_javascript_and_bubbles_before_the_png_is_rendered() {
    let html = r#"<div id="panel"><div id="button">Count 0</div><script>
        const button = document.getElementById("button");
        const panel = document.getElementById("panel");
        let count = 0;
        function increment(event) {
            if (event.currentTarget === this && event.type === "click") {
                count = count + 1;
                this.textContent = "Count " + count;
            }
        }
        function parentListener(event) {
            event.target.textContent = event.target.textContent + "!";
        }
        button.addEventListener("click", increment);
        panel.addEventListener("click", parentListener);
        </script></div>"#;
    let css = "#button { color: #ff0000; font-size: 24px; }";
    let initial = render(html, css);
    let clicked = render_with_args(html, css, &["--click", "button"]);
    let expected = render(r#"<div><div id="button">Count 1!</div></div>"#, css);
    assert!(initial.as_raw() != clicked.as_raw());
    assert!(
        clicked.as_raw() == expected.as_raw(),
        "click output differs from expected PNG"
    );
}

#[test]
fn local_classic_scripts_execute_between_inline_scripts() {
    let html = r#"<!doctype html><div><p id="output"></p>
        <script>let message = "before";</script>
        <script src="fixture.js" type="text/javascript">missing();</script>
        <script type="application/json">{"inert": true}</script>
        <script>document.getElementById("output").textContent = message + " after";</script>
        </div>"#;
    let css = "p { font-size: 24px; }";
    let image = render_with_files(
        html,
        css,
        &[],
        &[("fixture.js", r#"message = message + " external";"#)],
    );
    let expected = render(
        r#"<div><p id="output">before external after</p></div>"#,
        css,
    );
    assert!(
        image.as_raw() == expected.as_raw(),
        "scripts ran out of document order"
    );
}

#[test]
#[ignore = "requires ARTS_BROWSER_REACT pointing to the React development CommonJS bundle"]
fn real_react_create_element_supplies_text_for_the_png() {
    let bundle = std::env::var_os("ARTS_BROWSER_REACT").expect("set ARTS_BROWSER_REACT");
    let source = fs::read_to_string(bundle).expect("read the React CommonJS bundle");
    let html = r#"<div id="out"><script>
        const process = { env: { NODE_ENV: "development" } };
        const exports = {};
        </script><script src="react.js"></script><script>
        const element = exports.createElement("div", null, "React element");
        if (!exports.isValidElement(element)) { throw "invalid React element"; }
        document.getElementById("out").textContent = element.props.children;
        </script></div>"#;
    let actual = render_with_files(html, "", &[], &[("react.js", &source)]);
    let expected = render(r#"<div id="out">React element</div>"#, "");
    assert!(
        actual.as_raw() == expected.as_raw(),
        "React element text did not reach the PNG"
    );
}

#[test]
fn commonjs_files_keep_private_bindings_and_resolve_previous_exports() {
    let html = r#"<div id="out">
        <script data-module="counter" src="counter.js"></script>
        <script data-module="app" src="app.js"></script>
        <script>document.getElementById("out").textContent = require("app").label;</script>
        </div>"#;
    let sources = [
        (
            "counter.js",
            r#"const secret = 1; module.exports = function (count) { return count + secret; };"#,
        ),
        (
            "app.js",
            r#"const secret = 3; const counter = require("counter"); exports.label = "Count " + counter(secret);"#,
        ),
    ];
    let actual = render_with_files(html, "", &[], &sources);
    let expected = render(r#"<div id="out">Count 4</div>"#, "");
    assert!(
        actual.as_raw() == expected.as_raw(),
        "CommonJS exports did not reach the PNG"
    );
}
