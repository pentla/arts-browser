use crate::css::color::Color;
use crate::css::property::{property_type, Property};
use crate::html::{element_type, ElementType};
use anyhow::Result;

#[derive(Debug)]
pub struct StyleSheet {
    pub blocks: Vec<Block>,
}
impl StyleSheet {
    pub fn new() -> StyleSheet {
        StyleSheet { blocks: vec![] }
    }
    pub fn append_block(self: &mut Self, block: Block) {
        self.blocks.push(block);
    }
}

#[derive(Debug)]
pub struct Block {
    pub selectors: Vec<Selector>,
    pub declarations: Vec<Declaration>,
}

impl Block {
    pub fn new() -> Block {
        Block {
            selectors: vec![],
            declarations: vec![],
        }
    }
    pub fn set_selector(self: &mut Self, input: Selector) {
        self.selectors.push(input);
    }
    pub fn set_declaration(self: &mut Self, declaration: Declaration) {
        self.declarations.push(declaration);
    }
}
#[derive(Debug)]
pub struct Selector {
    pub element: Option<ElementType>,
    pub class: Vec<String>,
    pub id: Option<String>,
    pub attribute: Option<String>,
}

pub type Specificity = (usize, usize, usize);

impl Selector {
    pub fn new() -> Selector {
        Selector {
            element: None,
            class: vec![],
            id: None,
            attribute: None,
        }
    }
    pub fn specificity(&self) -> Specificity {
        let a = self.id.iter().count();
        let b = self.class.len();
        let c = self.element.iter().count();
        (a, b, c)
    }
    pub fn set_class(self: &mut Self, input: &str) {
        self.class.push(input.to_string());
    }
    pub fn set_id(self: &mut Self, input: &str) {
        self.id = Some(input.to_string());
    }
    pub fn set_element(self: &mut Self, input: &str) {
        self.element = Some(element_type(input));
    }
}

#[derive(Debug)]
pub struct Declaration {
    pub property: Property,
    pub value: Value,
}

fn get_px(input: &str) -> Option<f32> {
    if input == "0" {
        return Some(0.0);
    }
    input
        .strip_suffix("px")?
        .parse::<f32>()
        .ok()
        .filter(|value| value.is_finite())
}

impl Declaration {
    pub fn new(prop: &str, val: &str) -> Result<Declaration> {
        let property = property_type(prop);
        let value: Value = match property {
            Property::Margin
            | Property::MarginTop
            | Property::MarginLeft
            | Property::MarginRight
            | Property::MarginBottom => match get_px(val) {
                Some(px) => Value::Length(px, Unit::Px),
                None => Value::Keyword(val.to_string()),
            },
            Property::Width | Property::Height if val == "auto" => Value::Keyword(val.to_string()),
            Property::Width | Property::MinWidth | Property::MaxWidth => {
                match val.strip_suffix('%') {
                    Some(number) => match number.parse::<f32>() {
                        Ok(value) if value.is_finite() && value >= 0.0 => Value::Percentage(value),
                        _ => Value::Undefined,
                    },
                    None => match get_px(val) {
                        Some(px) if px >= 0.0 => Value::Length(px, Unit::Px),
                        _ => Value::Undefined,
                    },
                }
            }
            Property::Padding
            | Property::PaddingTop
            | Property::PaddingRight
            | Property::PaddingBottom
            | Property::PaddingLeft
            | Property::BorderWidth
            | Property::BorderTopWidth
            | Property::BorderRightWidth
            | Property::BorderBottomWidth
            | Property::BorderLeftWidth
            | Property::Height
            | Property::FontSize
            | Property::Gap => match get_px(val) {
                Some(px) if px >= 0.0 => Value::Length(px, Unit::Px),
                _ => Value::Undefined,
            },
            Property::FlexGrow | Property::FlexShrink | Property::LineHeight => {
                match val.parse::<f32>() {
                    Ok(number) if number.is_finite() && number >= 0.0 => Value::Number(number),
                    _ if property == Property::LineHeight => match get_px(val) {
                        Some(px) if px >= 0.0 => Value::Length(px, Unit::Px),
                        _ => Value::Undefined,
                    },
                    _ => Value::Undefined,
                }
            }
            Property::Top | Property::Right | Property::Bottom | Property::Left => {
                get_px(val).map_or(Value::Undefined, |px| Value::Length(px, Unit::Px))
            }
            Property::Display | Property::BoxSizing | Property::Position | Property::Overflow => {
                Value::Keyword(val.to_string())
            }
            Property::BackgroundColor | Property::Color | Property::BorderColor => {
                Color::new(val).map_or(Value::Undefined, Value::Color)
            }
            Property::Undefined => Value::Undefined,
        };
        Ok(Declaration { property, value })
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    Keyword(String),
    Color(Color),
    Length(f32, Unit),
    Percentage(f32),
    Number(f32),
    Undefined,
}

impl Value {
    pub fn to_px(&self) -> f32 {
        match *self {
            Value::Length(f, Unit::Px) => f,
            _ => 0.0,
        }
    }
}

#[derive(Debug, PartialEq, Clone)]
pub enum Unit {
    Px,
}
