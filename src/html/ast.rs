#[derive(Debug, Clone)]
pub struct Element {
    pub element_data: ElementData,
    pub children: Vec<Element>,
    pub script_src: Option<String>,
    pub script_type: Option<String>,
    pub script_module: Option<String>,
}

impl Element {
    pub fn new(name: String) -> Element {
        let elm_name = element_type(&*name);
        Element {
            element_data: ElementData {
                name: elm_name,
                text: String::from(""),
                id: String::from(""),
                class: String::from(""),
            },
            children: vec![],
            script_src: None,
            script_type: None,
            script_module: None,
        }
    }
    pub fn set_attr(self: &mut Self, key: &str, value: &str) {
        match key {
            "src" if self.element_data.name == ElementType::Script => {
                self.script_src = Some(value.into())
            }
            "type" if self.element_data.name == ElementType::Script => {
                self.script_type = Some(value.into())
            }
            "data-module" if self.element_data.name == ElementType::Script => {
                self.script_module = Some(value.into());
            }
            "id" => self.element_data.id = value.to_string(),
            "class" => self.element_data.class = value.to_string(),
            _ => {}
        };
    }
}

#[derive(Debug, Clone)]
pub struct ElementData {
    pub name: ElementType,
    pub text: String,
    pub id: String,
    pub class: String,
}

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum ElementType {
    Html,
    Body,
    Div,
    Span,
    Script,
    P,
    H1,
    H2,
    H3,
    H4,
    A,
    Em,
    Label,
    Input,
    Text,
    Error,
    Other,
    Undefined,
}

pub fn element_type(name: &str) -> ElementType {
    match name {
        "html" => ElementType::Html,
        "body" => ElementType::Body,
        "div" => ElementType::Div,
        "script" => ElementType::Script,
        "span" => ElementType::Span,
        "p" => ElementType::P,
        "h1" => ElementType::H1,
        "h2" => ElementType::H2,
        "h3" => ElementType::H3,
        "h4" => ElementType::H4,
        "a" => ElementType::A,
        "label" => ElementType::Label,
        "input" => ElementType::Input,
        "em" => ElementType::Em,
        "text" => ElementType::Text,
        "error" => ElementType::Error,
        "" => ElementType::Undefined,
        _ => ElementType::Other,
    }
}
