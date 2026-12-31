use crate::css::Color;
use crate::layout::Rect;
use crate::paint::DisplayCommand;
use std::iter::repeat;

#[derive(Debug)]
pub struct Canvas {
    pub pixels: Vec<Color>,
    pub width: usize,
    pub height: usize,
    clips: Vec<Rect>,
}

impl Canvas {
    pub fn new(width: usize, height: usize) -> Canvas {
        let white = Color {
            r: 255,
            g: 255,
            b: 255,
            a: 255,
        };
        return Canvas {
            pixels: repeat(white).take(width * height).collect(),
            width,
            height,
            clips: vec![Rect {
                width: width as f32,
                height: height as f32,
                ..Rect::default()
            }],
        };
    }
    pub fn paint_item(&mut self, item: &DisplayCommand) {
        let clip = *self.clips.last().unwrap();
        match item {
            DisplayCommand::PushClip(rect) => self.clips.push(clip.intersection(*rect)),
            DisplayCommand::PopClip => {
                self.clips.pop();
            }
            &DisplayCommand::SolidColor(color, rect) => {
                let rect = clip.intersection(rect);
                let x0 = rect.x as usize;
                let y0 = rect.y as usize;
                let x1 = (rect.x + rect.width) as usize;
                let y1 = (rect.y + rect.height) as usize;

                for y in y0..y1 {
                    for x in x0..x1 {
                        self.pixels[y * self.width + x] = color;
                    }
                }
            }

            DisplayCommand::FontSubpixel(color, metrics, bitmap) => {
                let left = metrics.x as i64 + i64::from(metrics.xmin);
                let top = metrics.y as i64 - metrics.height as i64 - i64::from(metrics.ymin);

                for y in 0..metrics.height {
                    let canvas_y = (top + y as i64) as usize;
                    if canvas_y < clip.y as usize || canvas_y >= (clip.y + clip.height) as usize {
                        continue;
                    }

                    for x in 0..metrics.width {
                        let canvas_x = (left + x as i64) as usize;
                        if canvas_x < clip.x as usize || canvas_x >= (clip.x + clip.width) as usize
                        {
                            continue;
                        }

                        let coverage_index = (y * metrics.width + x) * 3;
                        let pixel = &mut self.pixels[canvas_y * self.width + canvas_x];
                        pixel.r = blend_channel(color.r, pixel.r, bitmap[coverage_index]);
                        pixel.g = blend_channel(color.g, pixel.g, bitmap[coverage_index + 1]);
                        pixel.b = blend_channel(color.b, pixel.b, bitmap[coverage_index + 2]);
                    }
                }
            }
        }
    }
}

fn blend_channel(foreground: u8, background: u8, coverage: u8) -> u8 {
    let coverage = u32::from(coverage);
    let foreground = u32::from(foreground);
    let background = u32::from(background);
    ((foreground * coverage + background * (255 - coverage) + 127) / 255) as u8
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::font::FontMetrics;

    #[test]
    fn glyph_composites_each_channel_over_the_canvas() {
        let mut canvas = Canvas::new(1, 1);
        canvas.pixels[0] = Color::from_rgba(25, 100, 200, 255);
        canvas.paint_item(&DisplayCommand::FontSubpixel(
            Color::from_rgba(200, 50, 100, 255),
            FontMetrics {
                x: 0.0,
                y: 1.0,
                xmin: 0,
                ymin: 0,
                width: 1,
                height: 1,
            },
            vec![255, 0, 128],
        ));
        assert_eq!(canvas.pixels[0], Color::from_rgba(200, 100, 150, 255));
    }

    #[test]
    fn glyph_is_clipped_on_all_canvas_edges() {
        let mut canvas = Canvas::new(2, 2);
        let ink = Color::from_rgba(0, 0, 0, 255);
        canvas.paint_item(&DisplayCommand::FontSubpixel(
            ink,
            FontMetrics {
                x: 0.0,
                y: 3.0,
                xmin: -1,
                ymin: 0,
                width: 4,
                height: 4,
            },
            vec![255; 4 * 4 * 3],
        ));
        assert_eq!(canvas.pixels, vec![ink; 4]);
    }
}
