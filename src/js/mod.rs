use std::collections::HashMap;
use std::convert::TryFrom;
use std::iter::FromIterator;
use std::{
    fs,
    path::{Component, Path},
};

use anyhow::{anyhow, bail, Context, Result};
use indexmap::IndexMap;
use pest::{iterators::Pair, Parser};

use crate::html::{Element, ElementType};

#[derive(Parser)]
#[grammar = "js/javascript.pest"]
struct JavaScriptParser;

#[derive(Clone, Copy, Debug, PartialEq)]
enum ObjectMethod {
    Assign,
    Freeze,
    DefineProperty,
    GetOwnPropertyDescriptor,
}

#[derive(Clone)]
struct PropertyDescriptor {
    enumerable: bool,
    writable: bool,
    configurable: bool,
    getter: Option<usize>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum MathMethod {
    Clz32,
    Log,
    Min,
    Random,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum CollectionKind {
    Set,
    Map,
    WeakMap,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum CollectionMethod {
    Add,
    Set,
    Get,
    Has,
    Delete,
    Clear,
    ForEach,
}

struct Collection {
    kind: CollectionKind,
    entries: Vec<(Value, Value)>,
}

impl Collection {
    fn position(&self, key: &Value) -> Option<usize> {
        self.entries.iter().position(|(existing, _)| {
            existing == key || matches!((existing, key), (Value::Number(a), Value::Number(b)) if a.is_nan() && b.is_nan())
        })
    }

    fn insert(&mut self, key: Value, value: Value) -> Result<()> {
        if self.kind == CollectionKind::WeakMap
            && !matches!(
                key,
                Value::Object(_)
                    | Value::Array(_)
                    | Value::Function(_)
                    | Value::BoundFunction(_)
                    | Value::Element(_)
                    | Value::Document
                    | Value::Collection(_)
                    | Value::Regex(_)
                    | Value::Symbol(..)
            )
        {
            bail!("invalid WeakMap key");
        }
        if let Some(index) = self.position(&key) {
            self.entries[index].1 = value;
        } else {
            let key = if matches!(key, Value::Number(number) if number == 0.0) {
                Value::Number(0.0)
            } else {
                key
            };
            self.entries.push((key, value));
        }
        Ok(())
    }
}

#[derive(Clone, Debug, PartialEq)]
enum Value {
    Undefined,
    Null,
    Document,
    GetElementById,
    AddEventListener,
    StringReplace,
    Regex(usize),
    RegExpConstructor,
    RegExpTest,
    StringConstructor,
    StringFromCharCode,
    Array(usize),
    ArrayConstructor,
    ArrayIsArray,
    ArrayPush,
    ArrayConcat,
    HasOwnProperty,
    Console,
    ConsoleLog,
    Require,
    Performance,
    PerformanceNow,
    Math,
    MathMethod(MathMethod),
    NumberToString,
    StringSlice,
    StringToLowerCase,
    StringToUpperCase,
    StringSplit,
    Collection(usize),
    CollectionConstructor(CollectionKind),
    CollectionMethod(CollectionMethod),
    FunctionBind,
    FunctionCall,
    BoundFunction(usize),
    ErrorConstructor,
    Symbol(usize, Option<String>),
    SymbolConstructor,
    SymbolFor,
    SymbolKeyFor,
    Element(String),
    Function(usize),
    Object(usize),
    ObjectConstructor,
    ObjectMethod(ObjectMethod),
    Boolean(bool),
    Number(f64),
    String(String),
}

impl Value {
    fn type_name(&self) -> &'static str {
        match self {
            Self::Undefined => "undefined",
            Self::Function(_)
            | Self::GetElementById
            | Self::AddEventListener
            | Self::StringReplace
            | Self::RegExpConstructor
            | Self::RegExpTest
            | Self::StringConstructor
            | Self::StringFromCharCode
            | Self::ArrayConstructor
            | Self::ArrayIsArray
            | Self::ArrayPush
            | Self::ArrayConcat
            | Self::HasOwnProperty
            | Self::SymbolConstructor
            | Self::SymbolFor
            | Self::SymbolKeyFor
            | Self::ObjectConstructor
            | Self::ObjectMethod(_)
            | Self::ConsoleLog
            | Self::Require
            | Self::PerformanceNow
            | Self::MathMethod(_)
            | Self::NumberToString
            | Self::StringSlice
            | Self::StringToLowerCase
            | Self::StringToUpperCase
            | Self::StringSplit
            | Self::CollectionConstructor(_)
            | Self::CollectionMethod(_)
            | Self::FunctionBind
            | Self::FunctionCall
            | Self::BoundFunction(_)
            | Self::ErrorConstructor => "function",
            Self::Symbol(..) => "symbol",
            Self::Boolean(_) => "boolean",
            Self::Number(_) => "number",
            Self::String(_) => "string",
            _ => "object",
        }
    }

    fn is_truthy(&self) -> bool {
        match self {
            Self::Undefined | Self::Null => false,
            Self::Function(_)
            | Self::Object(_)
            | Self::Document
            | Self::Element(_)
            | Self::GetElementById
            | Self::AddEventListener
            | Self::StringReplace
            | Self::RegExpConstructor
            | Self::RegExpTest
            | Self::StringConstructor
            | Self::StringFromCharCode
            | Self::Regex(_)
            | Self::Array(_)
            | Self::ArrayConstructor
            | Self::ArrayIsArray
            | Self::ArrayPush
            | Self::ArrayConcat
            | Self::HasOwnProperty
            | Self::Performance
            | Self::Math
            | Self::Collection(_)
            | Self::Symbol(..)
            | Self::SymbolConstructor
            | Self::SymbolFor
            | Self::SymbolKeyFor
            | Self::ObjectConstructor
            | Self::ObjectMethod(_)
            | Self::Console
            | Self::ConsoleLog
            | Self::Require
            | Self::PerformanceNow
            | Self::MathMethod(_)
            | Self::NumberToString
            | Self::StringSlice
            | Self::StringToLowerCase
            | Self::StringToUpperCase
            | Self::StringSplit
            | Self::CollectionConstructor(_)
            | Self::CollectionMethod(_)
            | Self::FunctionBind
            | Self::FunctionCall
            | Self::BoundFunction(_)
            | Self::ErrorConstructor => true,
            Self::Boolean(value) => *value,
            Self::Number(value) => *value != 0.0 && !value.is_nan(),
            Self::String(value) => !value.is_empty(),
        }
    }

    fn loosely_equals(&self, other: &Self) -> bool {
        if self == other {
            return true;
        }
        match (self, other) {
            (Self::Null, Self::Undefined) | (Self::Undefined, Self::Null) => true,
            (
                Self::Number(_) | Self::Boolean(_),
                Self::Number(_) | Self::String(_) | Self::Boolean(_),
            )
            | (Self::String(_), Self::Number(_) | Self::Boolean(_)) => {
                self.as_number() == other.as_number()
            }
            _ => false,
        }
    }

    fn less_than(&self, other: &Self, equal: bool) -> bool {
        match (self, other) {
            (Self::String(left), Self::String(right)) => {
                left.encode_utf16().lt(right.encode_utf16()) || equal && left == right
            }
            _ => {
                let left = self.as_number();
                let right = other.as_number();
                left < right || equal && left == right
            }
        }
    }

    fn as_number(&self) -> f64 {
        match self {
            Self::Null => 0.0,
            Self::Undefined
            | Self::Function(_)
            | Self::Object(_)
            | Self::Document
            | Self::Element(_)
            | Self::GetElementById
            | Self::AddEventListener
            | Self::StringReplace
            | Self::RegExpConstructor
            | Self::RegExpTest
            | Self::StringConstructor
            | Self::StringFromCharCode
            | Self::Regex(_)
            | Self::Array(_)
            | Self::ArrayConstructor
            | Self::ArrayIsArray
            | Self::ArrayPush
            | Self::ArrayConcat
            | Self::HasOwnProperty
            | Self::Performance
            | Self::Math
            | Self::Collection(_)
            | Self::Symbol(..)
            | Self::SymbolConstructor
            | Self::SymbolFor
            | Self::SymbolKeyFor
            | Self::ObjectConstructor
            | Self::ObjectMethod(_)
            | Self::Console
            | Self::ConsoleLog
            | Self::Require
            | Self::PerformanceNow
            | Self::MathMethod(_)
            | Self::NumberToString
            | Self::StringSlice
            | Self::StringToLowerCase
            | Self::StringToUpperCase
            | Self::StringSplit
            | Self::CollectionConstructor(_)
            | Self::CollectionMethod(_)
            | Self::FunctionBind
            | Self::FunctionCall
            | Self::BoundFunction(_)
            | Self::ErrorConstructor => f64::NAN,
            Self::Boolean(value) => {
                if *value {
                    1.0
                } else {
                    0.0
                }
            }
            Self::Number(value) => *value,
            Self::String(value) if value.trim().is_empty() => 0.0,
            Self::String(value) => value.trim().parse().unwrap_or(f64::NAN),
        }
    }

    fn to_int32(&self) -> i32 {
        let number = self.as_number();
        if !number.is_finite() {
            return 0;
        }
        let modulus = 4_294_967_296.0;
        (number.trunc() % modulus) as i64 as i32
    }

    fn into_text(self) -> String {
        match self {
            Self::Undefined => "undefined".into(),
            Self::Null => "null".into(),
            Self::Document => "[object Document]".into(),
            Self::Element(_) => "[object Element]".into(),
            Self::StringReplace => "function replace() { [native code] }".into(),
            Self::Regex(_) => "[object RegExp]".into(),
            Self::RegExpConstructor
            | Self::RegExpTest
            | Self::StringConstructor
            | Self::StringFromCharCode => "[native function]".into(),
            Self::Array(_) => "[object Array]".into(),
            Self::ArrayConstructor => "function Array() { [native code] }".into(),
            Self::ArrayIsArray => "function isArray() { [native code] }".into(),
            Self::Symbol(_, description) => format!("Symbol({})", description.unwrap_or_default()),
            Self::SymbolConstructor => "function Symbol() { [native code] }".into(),
            Self::SymbolFor => "function for() { [native code] }".into(),
            Self::SymbolKeyFor => "function keyFor() { [native code] }".into(),
            Self::HasOwnProperty => "function hasOwnProperty() { [native code] }".into(),
            Self::ArrayConcat => "[native function]".into(),
            Self::ArrayPush => "function push() { [native code] }".into(),
            Self::AddEventListener => "function addEventListener() { [native code] }".into(),
            Self::GetElementById => "function getElementById() { [native code] }".into(),
            Self::Function(_) => "[function]".into(),
            Self::Object(_) => "[object Object]".into(),
            Self::Console => "[object console]".into(),
            Self::Performance => "[object Performance]".into(),
            Self::Math => "[object Math]".into(),
            Self::Collection(_) => "[object Collection]".into(),
            Self::ObjectConstructor
            | Self::ObjectMethod(_)
            | Self::ConsoleLog
            | Self::Require
            | Self::PerformanceNow
            | Self::MathMethod(_)
            | Self::NumberToString
            | Self::StringSlice
            | Self::StringToLowerCase
            | Self::StringToUpperCase
            | Self::StringSplit
            | Self::CollectionConstructor(_)
            | Self::CollectionMethod(_)
            | Self::FunctionBind
            | Self::FunctionCall
            | Self::BoundFunction(_)
            | Self::ErrorConstructor => "[function]".into(),
            Self::Boolean(value) => value.to_string(),
            Self::String(value) => value,
            Self::Number(value) if value == f64::INFINITY => "Infinity".into(),
            Self::Number(value) if value == f64::NEG_INFINITY => "-Infinity".into(),
            Self::Number(value) if value == 0.0 => "0".into(),
            Self::Number(value) => value.to_string(),
        }
    }
}

#[derive(Debug)]
struct Thrown(Value);

impl std::fmt::Display for Thrown {
    fn fmt(&self, output: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            output,
            "uncaught JavaScript exception: {}",
            self.0.clone().into_text()
        )
    }
}

impl std::error::Error for Thrown {}

#[derive(Debug)]
struct Break(Option<String>);

impl std::fmt::Display for Break {
    fn fmt(&self, output: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match &self.0 {
            Some(label) => write!(output, "unknown break label: {}", label),
            None => output.write_str("break outside a switch or loop"),
        }
    }
}

impl std::error::Error for Break {}

#[derive(Debug)]
struct Continue(Option<String>);

impl std::fmt::Display for Continue {
    fn fmt(&self, output: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match &self.0 {
            Some(label) => write!(output, "unknown continue label: {}", label),
            None => output.write_str("continue outside a loop"),
        }
    }
}

impl std::error::Error for Continue {}

struct Binding {
    value: Value,
    mutable: bool,
}

struct Scope {
    parent: Option<usize>,
    values: HashMap<String, Binding>,
}

struct Function<'a> {
    parameters: Vec<&'a str>,
    body: Pair<'a, Rule>,
    scope: usize,
    properties: IndexMap<String, Value>,
}

struct Listener {
    element_id: String,
    event_type: String,
    callback: usize,
}

struct RegexValue {
    compiled: regex::Regex,
    pattern: String,
    flags: String,
    global: bool,
    last_index: usize,
}

struct ArrayValue {
    length: u32,
    properties: IndexMap<String, Value>,
}

impl ArrayValue {
    fn index(key: &str) -> Option<u32> {
        let index: u32 = key.parse().ok()?;
        (index != u32::MAX && index.to_string() == key).then_some(index)
    }

    fn get(&self, key: &str) -> Value {
        if key == "length" {
            Value::Number(f64::from(self.length))
        } else {
            self.properties
                .get(key)
                .cloned()
                .unwrap_or_else(|| match key {
                    "push" => Value::ArrayPush,
                    "concat" => Value::ArrayConcat,
                    _ => Value::Undefined,
                })
        }
    }

    fn set_length(&mut self, length: f64) -> Result<()> {
        if !length.is_finite()
            || length < 0.0
            || length > f64::from(u32::MAX)
            || length.fract() != 0.0
        {
            bail!("invalid array length");
        }
        let length = length as u32;
        if length < self.length {
            self.properties
                .retain(|key, _| Self::index(key).map_or(true, |index| index < length));
        }
        self.length = length;
        Ok(())
    }

    fn set(&mut self, key: String, value: Value) -> Result<()> {
        if key == "length" {
            return self.set_length(value.as_number());
        }
        if let Some(index) = Self::index(&key) {
            self.length = self.length.max(index + 1);
        }
        self.properties.insert(key, value);
        Ok(())
    }
}

struct Runtime<'a> {
    scopes: Vec<Scope>,
    functions: Vec<Function<'a>>,
    bound_functions: Vec<(Value, Value, Vec<Value>)>,
    modules: HashMap<String, usize>,
    objects: Vec<IndexMap<String, Value>>,
    object_prototypes: HashMap<usize, usize>,
    descriptors: HashMap<(usize, String), PropertyDescriptor>,
    frozen_objects: std::collections::HashSet<usize>,
    object_prototype: Option<usize>,
    default_prototypes: std::collections::HashSet<usize>,
    listeners: Vec<Listener>,
    regexes: Vec<RegexValue>,
    arrays: Vec<ArrayValue>,
    collections: Vec<Collection>,
    symbol_registry: HashMap<String, usize>,
    next_symbol: usize,
    scope: usize,
    variable_scope: usize,
    call_depth: usize,
    loop_steps: usize,
    started: std::time::Instant,
    random_state: u64,
    receiver: Value,
}

impl<'a> Runtime<'a> {
    fn new() -> Self {
        Self {
            scopes: vec![Scope {
                parent: None,
                values: HashMap::new(),
            }],
            functions: Vec::new(),
            bound_functions: Vec::new(),
            modules: HashMap::new(),
            objects: Vec::new(),
            object_prototypes: HashMap::new(),
            descriptors: HashMap::new(),
            frozen_objects: std::collections::HashSet::new(),
            object_prototype: None,
            default_prototypes: std::collections::HashSet::new(),
            listeners: Vec::new(),
            regexes: Vec::new(),
            arrays: Vec::new(),
            collections: Vec::new(),
            symbol_registry: HashMap::new(),
            next_symbol: 2,
            scope: 0,
            variable_scope: 0,
            call_depth: 0,
            loop_steps: 0,
            started: std::time::Instant::now(),
            random_state: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(1, |time| time.as_nanos() as u64 | 1),
            receiver: Value::Undefined,
        }
    }

    fn new_symbol(&mut self, description: Option<String>) -> Value {
        let id = self.next_symbol;
        self.next_symbol += 1;
        Value::Symbol(id, description)
    }

    fn registered_symbol(&mut self, key: String) -> Value {
        if let Some(&id) = self.symbol_registry.get(&key) {
            return Value::Symbol(id, Some(key));
        }
        let value = self.new_symbol(Some(key.clone()));
        if let Value::Symbol(id, _) = &value {
            self.symbol_registry.insert(key, *id);
        }
        value
    }

    fn compile_regex(&mut self, pattern: &str, flags: &str) -> Result<Value> {
        let mut seen = std::collections::HashSet::new();
        let mut normalized = String::new();
        let mut chars = pattern.chars();
        while let Some(character) = chars.next() {
            if character == '\\' {
                let escaped = chars
                    .next()
                    .ok_or_else(|| anyhow!("unterminated regular expression escape"))?;
                if escaped != '/' {
                    normalized.push(character);
                }
                normalized.push(escaped);
            } else {
                normalized.push(character);
            }
        }
        let mut builder = regex::RegexBuilder::new(&normalized);
        for flag in flags.chars() {
            if !seen.insert(flag) {
                bail!("duplicate regular expression flag: {}", flag);
            }
            match flag {
                'g' => {}
                'i' => {
                    builder.case_insensitive(true);
                }
                'm' => {
                    builder.multi_line(true);
                }
                's' => {
                    builder.dot_matches_new_line(true);
                }
                _ => bail!("unsupported regular expression flag: {}", flag),
            }
        }
        let index = self.regexes.len();
        self.regexes.push(RegexValue {
            compiled: builder
                .build()
                .context("unsupported regular expression pattern")?,
            pattern: pattern.into(),
            flags: flags.into(),
            global: seen.contains(&'g'),
            last_index: 0,
        });
        Ok(Value::Regex(index))
    }

    fn regexp_constructor(&mut self, arguments: Vec<Value>, construct: bool) -> Result<Value> {
        let mut arguments = arguments.into_iter();
        let pattern = arguments.next().unwrap_or(Value::Undefined);
        let flags = arguments.next().unwrap_or(Value::Undefined);
        if let Value::Regex(index) = pattern {
            if !construct && flags == Value::Undefined {
                return Ok(Value::Regex(index));
            }
            let regex = &self.regexes[index];
            let pattern = regex.pattern.clone();
            let flags = if flags == Value::Undefined {
                regex.flags.clone()
            } else {
                flags.into_text()
            };
            return self.compile_regex(&pattern, &flags);
        }
        let pattern = if pattern == Value::Undefined {
            String::new()
        } else {
            pattern.into_text()
        };
        let flags = if flags == Value::Undefined {
            String::new()
        } else {
            flags.into_text()
        };
        self.compile_regex(&pattern, &flags)
    }

    fn collection_constructor(
        &mut self,
        kind: CollectionKind,
        arguments: Vec<Value>,
    ) -> Result<Value> {
        let mut collection = Collection {
            kind,
            entries: Vec::new(),
        };
        match arguments.first() {
            Some(Value::Array(index)) => {
                let values = &self.arrays[*index];
                if values.length > 100_000 {
                    bail!("collection input is too large");
                }
                for index in 0..values.length {
                    let entry = values.get(&index.to_string());
                    if kind == CollectionKind::Set {
                        collection.insert(entry.clone(), entry)?;
                    } else {
                        let pair = match entry {
                            Value::Array(index) => &self.arrays[index],
                            _ => bail!("Map entries must be pairs"),
                        };
                        collection.insert(pair.get("0"), pair.get("1"))?;
                    }
                }
            }
            None | Some(Value::Undefined | Value::Null) => {}
            _ => bail!("collection constructor currently requires an array iterable"),
        }
        let index = self.collections.len();
        self.collections.push(collection);
        Ok(Value::Collection(index))
    }

    fn array_from_values(&mut self, values: Vec<Value>) -> Result<Value> {
        let index = self.arrays.len();
        let length = u32::try_from(values.len()).context("invalid array length")?;
        self.arrays.push(ArrayValue {
            length,
            properties: values
                .into_iter()
                .enumerate()
                .map(|(key, value)| (key.to_string(), value))
                .collect(),
        });
        Ok(Value::Array(index))
    }

    fn array_constructor(&mut self, arguments: Vec<Value>) -> Result<Value> {
        if let [Value::Number(length)] = arguments.as_slice() {
            let mut array = ArrayValue {
                length: 0,
                properties: IndexMap::new(),
            };
            array.set_length(*length)?;
            let index = self.arrays.len();
            self.arrays.push(array);
            Ok(Value::Array(index))
        } else {
            self.array_from_values(arguments)
        }
    }

    fn function_property(&mut self, function: usize, name: &str) -> Value {
        if let Some(value) = self.functions[function].properties.get(name) {
            return value.clone();
        }
        if name == "prototype" {
            let index = self.objects.len();
            self.objects.push(IndexMap::from_iter([(
                "constructor".into(),
                Value::Function(function),
            )]));
            self.default_prototypes.insert(index);
            let prototype = Value::Object(index);
            self.functions[function]
                .properties
                .insert(name.into(), prototype.clone());
            prototype
        } else {
            Value::Undefined
        }
    }

    fn property_owner(&self, object: usize, name: &str) -> Option<usize> {
        let mut current = Some(object);
        while let Some(index) = current {
            if self.objects[index].contains_key(name) {
                return Some(index);
            }
            current = self.object_prototypes.get(&index).copied();
        }
        None
    }

    fn object_property(&self, object: usize, name: &str) -> Option<Value> {
        let owner = self.property_owner(object, name)?;
        self.objects[owner].get(name).cloned()
    }

    fn write_property(&mut self, object: usize, name: String, value: Value) -> Result<()> {
        let descriptor = self
            .property_owner(object, &name)
            .and_then(|owner| self.descriptors.get(&(owner, name.clone())));
        if self.frozen_objects.contains(&object)
            || descriptor.map_or(false, |property| !property.writable)
        {
            bail!("property {:?} is read-only", name);
        }
        self.objects[object].insert(name, value);
        Ok(())
    }

    fn object_prototype(&mut self) -> Value {
        if let Some(index) = self.object_prototype {
            return Value::Object(index);
        }
        let index = {
            let index = self.objects.len();
            self.objects.push(IndexMap::from_iter([(
                "hasOwnProperty".into(),
                Value::HasOwnProperty,
            )]));
            self.descriptors.insert(
                (index, "hasOwnProperty".into()),
                PropertyDescriptor {
                    enumerable: false,
                    writable: true,
                    configurable: true,
                    getter: None,
                },
            );
            index
        };
        self.object_prototype = Some(index);
        Value::Object(index)
    }

    fn own_property(&self, receiver: &Value, key: &str) -> Result<bool> {
        Ok(match receiver {
            Value::Object(index) => self.objects[*index].contains_key(key),
            Value::Array(index) => {
                key == "length" || self.arrays[*index].properties.contains_key(key)
            }
            Value::Function(index) => {
                key == "prototype" || self.functions[*index].properties.contains_key(key)
            }
            _ => bail!("hasOwnProperty requires an object receiver"),
        })
    }

    fn enumerable_keys(&self, receiver: Value) -> Result<Vec<String>> {
        fn append(
            properties: &IndexMap<String, Value>,
            keys: &mut Vec<String>,
            seen: &mut std::collections::HashSet<String>,
        ) {
            let mut numeric: Vec<_> = properties
                .keys()
                .filter_map(|key| ArrayValue::index(key).map(|index| (index, key)))
                .collect();
            numeric.sort_unstable_by_key(|(index, _)| *index);
            for key in numeric.into_iter().map(|(_, key)| key).chain(
                properties
                    .keys()
                    .filter(|key| ArrayValue::index(key).is_none()),
            ) {
                if seen.insert(key.clone()) {
                    keys.push(key.clone());
                }
            }
        }
        let (mut keys, mut seen) = (Vec::new(), std::collections::HashSet::new());
        match receiver {
            Value::Object(index) => {
                let mut current = Some(index);
                while let Some(index) = current {
                    if self.default_prototypes.contains(&index) {
                        seen.insert("constructor".into());
                    }
                    for name in self.objects[index].keys() {
                        if self
                            .descriptors
                            .get(&(index, name.clone()))
                            .map_or(false, |desc| !desc.enumerable)
                        {
                            seen.insert(name.clone());
                        }
                    }
                    append(&self.objects[index], &mut keys, &mut seen);
                    current = self.object_prototypes.get(&index).copied();
                }
            }
            Value::Array(index) => append(&self.arrays[index].properties, &mut keys, &mut seen),
            Value::Function(index) => {
                append(&self.functions[index].properties, &mut keys, &mut seen)
            }
            Value::Null | Value::Undefined => {}
            _ => bail!("for…in requires an object in this runtime"),
        }
        Ok(keys)
    }

    fn enter_scope(&mut self, parent: usize) {
        self.scope = self.scopes.len();
        self.scopes.push(Scope {
            parent: Some(parent),
            values: HashMap::new(),
        });
    }

    fn defining_scope(&self, name: &str) -> Option<usize> {
        let mut scope = Some(self.scope);
        while let Some(index) = scope {
            let frame = &self.scopes[index];
            if frame.values.contains_key(name) {
                return Some(index);
            }
            scope = frame.parent;
        }
        None
    }

    fn declare(&mut self, name: &str, value: Value, mutable: bool) -> Result<()> {
        let values = &mut self.scopes[self.scope].values;
        if values.contains_key(name) {
            bail!("binding `{}` is already defined", name);
        }
        values.insert(name.into(), Binding { value, mutable });
        Ok(())
    }
}

#[cfg(test)]
fn run_scripts(root: &mut Element) -> Result<()> {
    run_scripts_and_click(root, None, None)
}

enum Script {
    Inline(String),
    Local { src: String, module: Option<String> },
}

pub fn run_scripts_and_click(
    root: &mut Element,
    document_path: Option<&Path>,
    click_target: Option<&str>,
) -> Result<()> {
    let mut scripts = Vec::new();
    take_scripts(root, &mut scripts);
    let sources = scripts
        .into_iter()
        .map(|script| match script {
            Script::Inline(text) => Ok(("<inline>".into(), text, None)),
            Script::Local { src, module } => {
                let path = resolve_script_path(document_path, &src)?;
                let source = fs::read_to_string(&path)
                    .with_context(|| format!("cannot read script {}", path.display()))?;
                Ok((src, source, module))
            }
        })
        .collect::<Result<Vec<_>>>()?;

    let mut runtime = Runtime::new();
    for (name, script, module) in &sources {
        let result = match module {
            Some(module) => run_module(module, script, root, &mut runtime),
            None => run(script, root, &mut runtime),
        };
        result.with_context(|| format!("script {}", name))?;
    }
    if let Some(id) = click_target {
        dispatch_click(id, root, &mut runtime)?;
    }
    Ok(())
}

fn dispatch_click(id: &str, root: &mut Element, runtime: &mut Runtime<'_>) -> Result<()> {
    let mut path = Vec::new();
    if id.is_empty() || !event_path(root, id, &mut path) {
        bail!("click target {:?} was not found", id);
    }
    let target = Value::Element(id.into());
    let event = runtime.objects.len();
    runtime.objects.push(IndexMap::from_iter([
        ("type".into(), Value::String("click".into())),
        ("target".into(), target),
        ("currentTarget".into(), Value::Null),
    ]));

    for current_id in path {
        let receiver = Value::Element(current_id.clone());
        runtime.objects[event].insert("currentTarget".into(), receiver.clone());
        let callbacks: Vec<_> = runtime
            .listeners
            .iter()
            .filter(|listener| listener.element_id == current_id && listener.event_type == "click")
            .map(|listener| listener.callback)
            .collect();
        for callback in callbacks {
            call(
                callback,
                vec![Value::Object(event)],
                receiver.clone(),
                root,
                runtime,
            )?;
        }
    }
    runtime.objects[event].insert("currentTarget".into(), Value::Null);
    Ok(())
}

fn event_path(element: &Element, id: &str, path: &mut Vec<String>) -> bool {
    if element.element_data.id != id
        && !element
            .children
            .iter()
            .any(|child| event_path(child, id, path))
    {
        return false;
    }
    if !element.element_data.id.is_empty() {
        path.push(element.element_data.id.clone());
    }
    true
}

fn resolve_script_path(document_path: Option<&Path>, src: &str) -> Result<std::path::PathBuf> {
    let path = Path::new(src);
    if src.is_empty()
        || src.contains(':')
        || path.is_absolute()
        || path
            .components()
            .any(|part| matches!(part, Component::ParentDir))
    {
        bail!(
            "script src must be relative to the document directory: {:?}",
            src
        );
    }
    let document = document_path.ok_or_else(|| anyhow!("external script has no document path"))?;
    let directory = document
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or(Path::new("."))
        .canonicalize()?;
    let script = directory
        .join(path)
        .canonicalize()
        .with_context(|| format!("cannot resolve script {:?}", src))?;
    if !script.starts_with(&directory) || !script.is_file() {
        bail!(
            "script src must refer to a file inside the document directory: {:?}",
            src
        );
    }
    Ok(script)
}

fn take_scripts(node: &mut Element, scripts: &mut Vec<Script>) {
    node.children.retain_mut(|child| {
        if child.element_data.name == ElementType::Script {
            let kind = child.script_type.as_deref().unwrap_or("").trim();
            let module = child.script_module.take();
            if kind.is_empty()
                || kind.eq_ignore_ascii_case("text/javascript")
                || kind.eq_ignore_ascii_case("application/javascript")
            {
                let script = match child.script_src.take() {
                    Some(src) => Script::Local { src, module },
                    None => Script::Inline(std::mem::take(&mut child.element_data.text)),
                };
                scripts.push(script);
            }
            false
        } else {
            take_scripts(child, scripts);
            true
        }
    });
}

fn run_module<'a>(
    name: &str,
    source: &'a str,
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<()> {
    if name.trim().is_empty() || runtime.modules.contains_key(name) {
        bail!("invalid or duplicate CommonJS module name: {:?}", name);
    }
    let exports = runtime.objects.len();
    runtime.objects.push(IndexMap::new());
    let module = runtime.objects.len();
    runtime.objects.push(IndexMap::from_iter([(
        "exports".into(),
        Value::Object(exports),
    )]));
    runtime.modules.insert(name.into(), module);

    let previous_scope = runtime.scope;
    let previous_variable_scope = runtime.variable_scope;
    let previous_receiver = std::mem::replace(&mut runtime.receiver, Value::Object(exports));
    runtime.enter_scope(0);
    runtime.variable_scope = runtime.scope;
    let result = (|| {
        runtime.declare("exports", Value::Object(exports), true)?;
        runtime.declare("module", Value::Object(module), true)?;
        runtime.declare("require", Value::Require, true)?;
        run(source, root, runtime)
    })();
    runtime.scope = previous_scope;
    runtime.variable_scope = previous_variable_scope;
    runtime.receiver = previous_receiver;
    if result.is_err() {
        runtime.modules.remove(name);
    }
    result
}

fn run<'a>(source: &'a str, root: &mut Element, runtime: &mut Runtime<'a>) -> Result<()> {
    let program = JavaScriptParser::parse(Rule::program, source)?
        .next()
        .unwrap();
    if execute_statements(program.into_inner(), root, runtime)?.is_some() {
        bail!("return outside a function");
    }
    Ok(())
}

fn execute_statements<'a>(
    statements: pest::iterators::Pairs<'a, Rule>,
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<Option<Value>> {
    for declaration in statements
        .clone()
        .filter(|statement| statement.as_rule() == Rule::function)
    {
        execute(declaration, root, runtime)?;
    }
    for statement in statements.filter(|statement| statement.as_rule() != Rule::function) {
        if let Some(result) = execute(statement, root, runtime)? {
            return Ok(Some(result));
        }
    }
    Ok(None)
}

fn execute<'a>(
    statement: Pair<'a, Rule>,
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<Option<Value>> {
    let rule = statement.as_rule();
    if rule == Rule::sequence {
        evaluate(statement, root, runtime)?;
        return Ok(None);
    }
    let mut parts = statement.into_inner();
    match rule {
        Rule::declaration => {
            let kind = parts.next().unwrap().as_str();
            for declarator in parts {
                let mut fields = declarator.into_inner();
                let name = fields.next().unwrap().as_str();
                let initializer = fields.next();
                if kind == "const" && initializer.is_none() {
                    bail!("constant {:?} requires an initializer", name);
                }
                let initialized = initializer.is_some();
                let value = match initializer {
                    Some(expression) => evaluate(expression, root, runtime)?,
                    None => Value::Undefined,
                };
                if kind == "var" {
                    let values = &mut runtime.scopes[runtime.variable_scope].values;
                    match values.get_mut(name) {
                        Some(binding) if !binding.mutable => {
                            bail!("cannot redeclare constant: {}", name)
                        }
                        Some(binding) if initialized => binding.value = value,
                        Some(_) => {}
                        None => {
                            values.insert(
                                name.into(),
                                Binding {
                                    value,
                                    mutable: true,
                                },
                            );
                        }
                    }
                } else {
                    runtime.declare(name, value, kind != "const")?;
                }
            }
        }
        Rule::function => {
            let name = parts.nth(1).unwrap().as_str();
            let parameters = parts
                .next()
                .unwrap()
                .into_inner()
                .map(|parameter| parameter.as_str())
                .collect();
            let body = parts.next().unwrap();
            let index = runtime.functions.len();
            runtime.declare(name, Value::Function(index), true)?;
            runtime.functions.push(Function {
                parameters,
                body,
                scope: runtime.scope,
                properties: IndexMap::new(),
            });
        }
        Rule::return_statement => {
            if runtime.call_depth == 0 {
                bail!("return outside a function");
            }
            let value = match parts.nth(1) {
                Some(expression) => evaluate(expression, root, runtime)?,
                None => Value::Undefined,
            };
            return Ok(Some(value));
        }
        Rule::throw_statement => {
            let value = evaluate(parts.nth(1).unwrap(), root, runtime)?;
            return Err(Thrown(value).into());
        }
        Rule::break_statement => {
            let label = parts.nth(1).map(|name| name.as_str().to_owned());
            return Err(Break(label).into());
        }
        Rule::labelled_statement => {
            return execute_labelled(
                parts.next().unwrap().as_str(),
                parts.next().unwrap(),
                root,
                runtime,
            );
        }
        Rule::continue_statement => {
            let label = parts.nth(1).map(|name| name.as_str().to_owned());
            return Err(Continue(label).into());
        }
        Rule::for_in_statement => return execute_for_in(parts, &[], root, runtime),
        Rule::for_statement | Rule::while_statement | Rule::do_statement => {
            return execute_loop(rule, parts, &[], root, runtime);
        }
        Rule::switch_statement => return execute_switch(parts, root, runtime),
        Rule::try_statement => return execute_try(parts, root, runtime),
        Rule::conditional => {
            let condition = evaluate(parts.next().unwrap(), root, runtime)?;
            let consequent = parts.next().unwrap();
            let branch = if condition.is_truthy() {
                Some(consequent)
            } else {
                parts.next()
            };
            if let Some(branch) = branch {
                return execute(branch, root, runtime);
            }
        }
        Rule::block => {
            let previous = runtime.scope;
            runtime.enter_scope(previous);
            let result = execute_statements(parts, root, runtime);
            runtime.scope = previous;
            return result;
        }
        Rule::EOI | Rule::empty_statement => {}
        _ => unreachable!(),
    }
    Ok(None)
}

fn execute_labelled<'a>(
    label: &'a str,
    mut statement: Pair<'a, Rule>,
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<Option<Value>> {
    let mut labels = vec![label];
    while statement.as_rule() == Rule::labelled_statement {
        let mut parts = statement.into_inner();
        labels.push(parts.next().unwrap().as_str());
        statement = parts.next().unwrap();
    }
    let rule = statement.as_rule();
    let result = match rule {
        Rule::for_in_statement => execute_for_in(statement.into_inner(), &labels, root, runtime),
        Rule::for_statement | Rule::while_statement | Rule::do_statement => {
            execute_loop(rule, statement.into_inner(), &labels, root, runtime)
        }
        _ => execute(statement, root, runtime),
    };
    match result {
        Err(error)
            if error
                .downcast_ref::<Break>()
                .and_then(|jump| jump.0.as_deref())
                .map_or(false, |target| labels.contains(&target)) =>
        {
            Ok(None)
        }
        result => result,
    }
}

fn continue_here(error: &anyhow::Error, labels: &[&str]) -> bool {
    error.downcast_ref::<Continue>().map_or(false, |jump| {
        jump.0
            .as_deref()
            .map_or(true, |label| labels.contains(&label))
    })
}

fn execute_for_in<'a>(
    mut parts: impl Iterator<Item = Pair<'a, Rule>>,
    labels: &[&str],
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<Option<Value>> {
    let first = parts.next().unwrap();
    let (kind, name) = if first.as_rule() == Rule::binding_kind {
        (Some(first.as_str()), parts.next().unwrap().as_str())
    } else {
        (None, first.as_str())
    };
    parts.next(); // in keyword
    let receiver = evaluate(parts.next().unwrap(), root, runtime)?;
    let body = parts.next().unwrap();
    let keys = runtime.enumerable_keys(receiver)?;
    if kind == Some("var") {
        runtime.scopes[runtime.variable_scope]
            .values
            .entry(name.into())
            .or_insert(Binding {
                value: Value::Undefined,
                mutable: true,
            });
    }
    for key in keys {
        runtime.loop_steps += 1;
        if runtime.loop_steps > 100_000 {
            bail!("JavaScript loop iteration limit exceeded");
        }
        let previous = runtime.scope;
        let value = Value::String(key);
        match kind {
            Some("const" | "let") => {
                runtime.enter_scope(previous);
                runtime.declare(name, value, kind == Some("let"))?;
            }
            _ => {
                let index = if kind == Some("var") {
                    runtime.variable_scope
                } else {
                    runtime
                        .defining_scope(name)
                        .ok_or_else(|| anyhow!("undefined variable: {}", name))?
                };
                let binding = runtime.scopes[index].values.get_mut(name).unwrap();
                if !binding.mutable {
                    bail!("cannot assign to constant: {}", name);
                }
                binding.value = value;
            }
        }
        let result = execute(body.clone(), root, runtime);
        runtime.scope = previous;
        match result {
            Ok(Some(value)) => return Ok(Some(value)),
            Ok(None) => {}
            Err(error) if matches!(error.downcast_ref::<Break>(), Some(Break(None))) => break,
            Err(error) if continue_here(&error, labels) => {}
            Err(error) => return Err(error),
        }
    }
    Ok(None)
}

fn execute_loop<'a>(
    rule: Rule,
    mut parts: impl Iterator<Item = Pair<'a, Rule>>,
    labels: &[&str],
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<Option<Value>> {
    let previous = runtime.scope;
    runtime.enter_scope(previous);
    let result = (|| {
        let (test, update, body) = match rule {
            Rule::for_statement => {
                if let Some(initializer) = parts.next().unwrap().into_inner().next() {
                    execute(initializer, root, runtime)?;
                }
                let test = parts.next().unwrap().into_inner().next();
                let update = parts.next().unwrap().into_inner().next();
                (test, update, parts.next().unwrap())
            }
            Rule::while_statement => (parts.next(), None, parts.next().unwrap()),
            Rule::do_statement => {
                let body = parts.next().unwrap();
                (parts.next(), None, body)
            }
            _ => unreachable!(),
        };
        let mut first = true;
        loop {
            if !(first && rule == Rule::do_statement) {
                if let Some(test) = &test {
                    if !evaluate(test.clone(), root, runtime)?.is_truthy() {
                        return Ok(None);
                    }
                }
            }
            first = false;
            runtime.loop_steps += 1;
            if runtime.loop_steps > 100_000 {
                bail!("JavaScript loop iteration limit exceeded");
            }
            match execute(body.clone(), root, runtime) {
                Ok(Some(value)) => return Ok(Some(value)),
                Ok(None) => {}
                Err(error) if matches!(error.downcast_ref::<Break>(), Some(Break(None))) => {
                    return Ok(None)
                }
                Err(error) if continue_here(&error, labels) => {}
                Err(error) => return Err(error),
            }
            if let Some(update) = &update {
                evaluate(update.clone(), root, runtime)?;
            }
        }
    })();
    runtime.scope = previous;
    result
}

fn execute_switch<'a>(
    mut parts: impl Iterator<Item = Pair<'a, Rule>>,
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<Option<Value>> {
    let discriminant = evaluate(parts.next().unwrap(), root, runtime)?;
    let cases: Vec<_> = parts.collect();
    let previous = runtime.scope;
    runtime.enter_scope(previous);
    let result: Result<Option<Value>> = (|| {
        let mut matching = None;
        let mut default = None;
        for (index, clause) in cases.iter().enumerate() {
            if clause.as_rule() == Rule::default_clause {
                default = Some(index);
            } else {
                let label = clause.clone().into_inner().next().unwrap();
                if evaluate(label, root, runtime)? == discriminant {
                    matching = Some(index);
                    break;
                }
            }
        }
        if let Some(start) = matching.or(default) {
            for clause in cases.into_iter().skip(start) {
                let skip_label = usize::from(clause.as_rule() == Rule::case_clause);
                for statement in clause.into_inner().skip(skip_label) {
                    if let Some(value) = execute(statement, root, runtime)? {
                        return Ok(Some(value));
                    }
                }
            }
        }
        Ok(None)
    })();
    runtime.scope = previous;
    match result {
        Err(error) if matches!(error.downcast_ref::<Break>(), Some(Break(None))) => Ok(None),
        result => result,
    }
}

fn execute_try<'a>(
    mut parts: impl Iterator<Item = Pair<'a, Rule>>,
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<Option<Value>> {
    let mut result = execute(parts.next().unwrap(), root, runtime);
    for clause in parts {
        let rule = clause.as_rule();
        let mut body = clause.into_inner();
        match rule {
            Rule::catch_clause => {
                if let Err(error) = &result {
                    if let Some(thrown) = error.downcast_ref::<Thrown>() {
                        let previous = runtime.scope;
                        runtime.enter_scope(previous);
                        let value = thrown.0.clone();
                        result = (|| {
                            let first = body.next().unwrap();
                            let block = if first.as_rule() == Rule::identifier {
                                runtime.declare(first.as_str(), value, true)?;
                                body.next().unwrap()
                            } else {
                                first
                            };
                            execute(block, root, runtime)
                        })();
                        runtime.scope = previous;
                    }
                }
            }
            Rule::finally_clause => {
                let cleanup = execute(body.next().unwrap(), root, runtime);
                if !matches!(cleanup, Ok(None)) {
                    result = cleanup;
                }
            }
            _ => unreachable!(),
        }
    }
    result
}

fn call<'a>(
    index: usize,
    arguments: Vec<Value>,
    receiver: Value,
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<Value> {
    if runtime.call_depth >= 64 {
        bail!("JavaScript call depth limit exceeded");
    }
    let function = &runtime.functions[index];
    let parent = function.scope;
    let parameters = function.parameters.clone();
    let body = function.body.clone();
    let previous = runtime.scope;
    runtime.enter_scope(parent);
    let previous_variable_scope = std::mem::replace(&mut runtime.variable_scope, runtime.scope);
    runtime.call_depth += 1;
    let previous_receiver = std::mem::replace(&mut runtime.receiver, receiver);
    let result = (|| {
        if !parameters.contains(&"arguments") {
            let mut properties = IndexMap::from_iter(
                arguments
                    .iter()
                    .cloned()
                    .enumerate()
                    .map(|(index, value)| (index.to_string(), value)),
            );
            properties.insert("length".into(), Value::Number(arguments.len() as f64));
            let index = runtime.objects.len();
            runtime.objects.push(properties);
            runtime.declare("arguments", Value::Object(index), true)?;
        }
        let mut arguments = arguments.into_iter();
        for name in parameters {
            runtime.declare(name, arguments.next().unwrap_or(Value::Undefined), true)?;
        }
        Ok(execute(body, root, runtime)?.unwrap_or(Value::Undefined))
    })();
    runtime.call_depth -= 1;
    runtime.variable_scope = previous_variable_scope;
    runtime.receiver = previous_receiver;
    runtime.scope = previous;
    result.map_err(|error: anyhow::Error| {
        if error.is::<Break>() || error.is::<Continue>() {
            anyhow!("{}", error)
        } else {
            error
        }
    })
}

fn bitwise(operator: &str, left: &Value, right: &Value) -> Value {
    let left = left.to_int32();
    let right = right.to_int32();
    let shift = (right as u32) & 31;
    let number = match operator {
        "&" | "&=" => f64::from(left & right),
        "|" | "|=" => f64::from(left | right),
        "^" | "^=" => f64::from(left ^ right),
        "<<" | "<<=" => f64::from(left << shift),
        ">>" | ">>=" => f64::from(left >> shift),
        ">>>" | ">>>=" => f64::from((left as u32) >> shift),
        _ => unreachable!(),
    };
    Value::Number(number)
}

fn assignment_value(operator: &str, left: Value, right: Value) -> Value {
    match operator {
        "=" => right,
        "+=" => add(left, right),
        "-=" => Value::Number(left.as_number() - right.as_number()),
        "*=" => Value::Number(left.as_number() * right.as_number()),
        "/=" => Value::Number(left.as_number() / right.as_number()),
        "%=" => Value::Number(left.as_number() % right.as_number()),
        "&=" | "|=" | "^=" | "<<=" | ">>=" | ">>>=" => bitwise(operator, &left, &right),
        _ => unreachable!(),
    }
}

fn add(left: Value, right: Value) -> Value {
    if matches!(left, Value::String(_)) || matches!(right, Value::String(_)) {
        Value::String(left.into_text() + &right.into_text())
    } else {
        Value::Number(left.as_number() + right.as_number())
    }
}

fn assign<'a>(
    mut parts: impl Iterator<Item = Pair<'a, Rule>>,
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<Value> {
    let mut target: Vec<_> = parts.next().unwrap().into_inner().collect();
    let operator = parts.next().unwrap().as_str();
    let initializer = parts.next().unwrap();
    if target.len() == 1 && target[0].as_rule() == Rule::identifier {
        let name = target[0].as_str();
        let index = runtime
            .defining_scope(name)
            .ok_or_else(|| anyhow!("undefined variable: {}", name))?;
        let left = runtime.scopes[index].values[name].value.clone();
        let right = evaluate(initializer, root, runtime)?;
        let value = assignment_value(operator, left, right);
        let binding = runtime.scopes[index].values.get_mut(name).unwrap();
        if !binding.mutable {
            bail!("cannot assign to constant: {}", name);
        }
        binding.value = value.clone();
        return Ok(value);
    }
    let property = target
        .pop()
        .filter(|part| matches!(part.as_rule(), Rule::named_member | Rule::computed_member))
        .ok_or_else(|| anyhow!("invalid assignment target"))?;
    let receiver = evaluate_postfix(target.into_iter(), root, runtime)?;
    let name = member_key(property, root, runtime)?;
    let left = if operator == "=" {
        Value::Undefined
    } else {
        match &receiver {
            Value::Array(index) => runtime.arrays[*index].get(&name),
            Value::Function(index) => runtime.function_property(*index, &name),
            Value::Object(index) => read_object_property(*index, &name, root, runtime)?,
            Value::Element(id) if name == "textContent" => {
                let element = find_by_id(root, id)
                    .ok_or_else(|| anyhow!("element {:?} is no longer in the document", id))?;
                let mut text = String::new();
                collect_text(element, &mut text);
                Value::String(text)
            }
            _ => bail!("compound assignment requires a writable property"),
        }
    };
    let right = evaluate(initializer, root, runtime)?;
    let value = assignment_value(operator, left, right);
    let stored_value = value.clone();
    match receiver {
        Value::Regex(index) if name == "lastIndex" => {
            runtime.regexes[index].last_index = value.as_number().max(0.0) as usize;
        }
        Value::Function(index) => {
            runtime.functions[index].properties.insert(name, value);
        }
        Value::Array(index) => runtime.arrays[index].set(name, value)?,
        Value::Object(index) => {
            runtime.write_property(index, name, value)?;
        }
        Value::Element(id) if name == "textContent" => {
            let element = find_by_id_mut(root, &id)
                .ok_or_else(|| anyhow!("element {:?} is no longer in the document", id))?;
            element.children.clear();
            let content = if value == Value::Null {
                String::new()
            } else {
                value.into_text()
            };
            if !content.is_empty() {
                let mut text = Element::new("text".into());
                text.element_data.text = content;
                element.children.push(text);
            }
        }
        Value::Null => bail!(
            "cannot set property {:?}: getElementById returned null or the receiver is null",
            name
        ),
        _ => bail!("property assignment requires a writable object"),
    }
    Ok(stored_value)
}

fn evaluate<'a>(
    node: Pair<'a, Rule>,
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<Value> {
    let source = node.as_str();
    match node.as_rule() {
        Rule::prefix_update | Rule::postfix_update => {
            let mut parts = node.into_inner();
            let first = parts.next().unwrap();
            let second = parts.next().unwrap();
            let prefix = first.as_rule() == Rule::update_operator;
            let (target, operator) = if prefix {
                (second, first)
            } else {
                (first, second)
            };
            let adjust = |old: f64| {
                if operator.as_str() == "++" {
                    old + 1.0
                } else {
                    old - 1.0
                }
            };
            let mut parts: Vec<_> = target.into_inner().collect();
            let result = |value: &mut Value| {
                let old = value.as_number();
                let new = adjust(old);
                *value = Value::Number(new);
                Value::Number(if prefix { new } else { old })
            };
            if parts.len() == 1 && parts[0].as_rule() == Rule::identifier {
                let name = parts[0].as_str();
                let index = runtime
                    .defining_scope(name)
                    .ok_or_else(|| anyhow!("undefined variable: {}", name))?;
                let binding = runtime.scopes[index].values.get_mut(name).unwrap();
                if !binding.mutable {
                    bail!("cannot assign to constant: {}", name);
                }
                return Ok(result(&mut binding.value));
            }
            let property = parts
                .pop()
                .filter(|part| matches!(part.as_rule(), Rule::named_member | Rule::computed_member))
                .ok_or_else(|| anyhow!("invalid update target"))?;
            let receiver = evaluate_postfix(parts.into_iter(), root, runtime)?;
            let name = member_key(property, root, runtime)?;
            match receiver {
                Value::Object(index) => {
                    let mut value = runtime
                        .object_property(index, &name)
                        .unwrap_or(Value::Undefined);
                    let updated = result(&mut value);
                    runtime.write_property(index, name, value)?;
                    Ok(updated)
                }
                Value::Array(index) => {
                    let array = &mut runtime.arrays[index];
                    let mut value = array.get(&name);
                    let updated = result(&mut value);
                    array.set(name, value)?;
                    Ok(updated)
                }
                _ => bail!("update target requires a writable property"),
            }
        }
        Rule::null => Ok(Value::Null),
        Rule::identifier if source == "undefined" && runtime.defining_scope(source).is_none() => {
            Ok(Value::Undefined)
        }
        Rule::identifier if source == "this" => Ok(runtime.receiver.clone()),
        Rule::identifier => runtime
            .defining_scope(source)
            .map(|index| runtime.scopes[index].values[source].value.clone())
            .or_else(|| global(source))
            .ok_or_else(|| anyhow!("undefined variable: {}", source)),
        Rule::function_expression => {
            let mut parts = node.into_inner().skip(1);
            let first = parts.next().unwrap();
            let (name, parameters) = if first.as_rule() == Rule::identifier {
                (Some(first.as_str()), parts.next().unwrap())
            } else {
                (None, first)
            };
            let index = runtime.functions.len();
            let previous = runtime.scope;
            if let Some(name) = name {
                runtime.enter_scope(previous);
                runtime.declare(name, Value::Function(index), false)?;
            }
            runtime.functions.push(Function {
                parameters: parameters
                    .into_inner()
                    .map(|parameter| parameter.as_str())
                    .collect(),
                body: parts.next().unwrap(),
                scope: runtime.scope,
                properties: IndexMap::new(),
            });
            runtime.scope = previous;
            Ok(Value::Function(index))
        }
        Rule::sequence => {
            let mut result = Value::Undefined;
            for expression in node.into_inner() {
                result = evaluate(expression, root, runtime)?;
            }
            Ok(result)
        }
        Rule::expression => evaluate(node.into_inner().next().unwrap(), root, runtime),
        Rule::assignment_expression => assign(node.into_inner(), root, runtime),
        Rule::ternary => {
            let mut parts = node.into_inner();
            let condition = evaluate(parts.next().unwrap(), root, runtime)?;
            match parts.next() {
                Some(then_expression) if condition.is_truthy() => {
                    evaluate(then_expression, root, runtime)
                }
                Some(_) => evaluate(parts.next().unwrap(), root, runtime),
                None => Ok(condition),
            }
        }
        Rule::unary => {
            let mut parts = node.into_inner();
            let first = parts.next().unwrap();
            let operand = match parts.next() {
                Some(operand) => operand,
                None => return evaluate(first, root, runtime),
            };
            if first.as_str() == "delete" {
                return delete_operand(operand, root, runtime).map(Value::Boolean);
            }
            if first.as_str() == "typeof" && unbound_identifier(operand.clone(), runtime) {
                return Ok(Value::String("undefined".into()));
            }
            let value = evaluate(operand, root, runtime)?;
            match first.as_str() {
                "typeof" => Ok(Value::String(value.type_name().into())),
                "void" => Ok(Value::Undefined),
                "!" => Ok(Value::Boolean(!value.is_truthy())),
                "~" => Ok(Value::Number(f64::from(!value.to_int32()))),
                "+" => Ok(Value::Number(value.as_number())),
                "-" => Ok(Value::Number(-value.as_number())),
                _ => unreachable!(),
            }
        }
        Rule::construct => {
            let mut parts = node.into_inner().skip(1);
            let constructor = evaluate_postfix(parts.next().unwrap().into_inner(), root, runtime)?;
            let arguments = match parts.next() {
                Some(arguments) => arguments
                    .into_inner()
                    .map(|arg| evaluate(arg, root, runtime))
                    .collect::<Result<Vec<_>>>()?,
                None => Vec::new(),
            };
            match constructor {
                Value::Function(function) => {
                    let prototype = runtime.function_property(function, "prototype");
                    let index = runtime.objects.len();
                    runtime.objects.push(IndexMap::new());
                    if let Value::Object(prototype) = prototype {
                        runtime.object_prototypes.insert(index, prototype);
                    }
                    let receiver = Value::Object(index);
                    let result = call(function, arguments, receiver.clone(), root, runtime)?;
                    match result {
                        Value::Object(_)
                        | Value::Array(_)
                        | Value::Function(_)
                        | Value::Element(_)
                        | Value::Document
                        | Value::Regex(_) => Ok(result),
                        _ => Ok(receiver),
                    }
                }
                Value::ArrayConstructor => runtime.array_constructor(arguments),
                Value::RegExpConstructor => runtime.regexp_constructor(arguments, true),
                Value::CollectionConstructor(kind) => {
                    runtime.collection_constructor(kind, arguments)
                }
                Value::ErrorConstructor => Ok(make_error(arguments, runtime)),
                _ => bail!("value is not a constructor"),
            }
        }
        Rule::postfix => evaluate_postfix(node.into_inner(), root, runtime),
        Rule::regex_literal => {
            let mut parts = node.into_inner();
            let pattern = parts.next().unwrap().as_str();
            let flags = parts.next().unwrap().as_str();
            runtime.compile_regex(pattern, flags)
        }
        Rule::array => {
            let values = node
                .into_inner()
                .map(|item| evaluate(item, root, runtime))
                .collect::<Result<Vec<_>>>()?;
            runtime.array_from_values(values)
        }
        Rule::object => {
            let mut properties = IndexMap::new();
            for property in node.into_inner() {
                let mut parts = property.into_inner();
                let key = parts.next().unwrap();
                let name = match key.as_rule() {
                    Rule::string => decode_string(key.as_str())?,
                    Rule::number => Value::Number(key.as_str().parse()?).into_text(),
                    _ => key.as_str().to_owned(),
                };
                properties.insert(name, evaluate(parts.next().unwrap(), root, runtime)?);
            }
            let index = runtime.objects.len();
            runtime.objects.push(properties);
            Ok(Value::Object(index))
        }
        Rule::boolean => Ok(Value::Boolean(source == "true")),
        Rule::number => Ok(Value::Number(source.parse()?)),
        Rule::string => decode_string(source).map(Value::String),
        Rule::logical_or | Rule::logical_and => {
            let mut parts = node.into_inner();
            let mut left = evaluate(parts.next().unwrap(), root, runtime)?;
            while let Some(operator) = parts.next() {
                let right = parts.next().unwrap();
                if (operator.as_rule() == Rule::and_operator) == left.is_truthy() {
                    left = evaluate(right, root, runtime)?;
                }
            }
            Ok(left)
        }
        Rule::equality
        | Rule::comparison
        | Rule::shift
        | Rule::sum
        | Rule::term
        | Rule::bit_or
        | Rule::bit_xor
        | Rule::bit_and => {
            let mut parts = node.into_inner();
            let mut left = evaluate(parts.next().unwrap(), root, runtime)?;
            while let Some(operator) = parts.next() {
                let right = evaluate(parts.next().unwrap(), root, runtime)?;
                left = match operator.as_str() {
                    "&" | "|" | "^" | "<<" | ">>" | ">>>" => {
                        bitwise(operator.as_str(), &left, &right)
                    }
                    "===" => Value::Boolean(left == right),
                    "!==" => Value::Boolean(left != right),
                    "==" => Value::Boolean(left.loosely_equals(&right)),
                    "!=" => Value::Boolean(!left.loosely_equals(&right)),
                    "instanceof" => Value::Boolean(instance_of(&left, right, runtime)?),
                    "in" => {
                        let key = left.into_text();
                        let exists = match right {
                            Value::Object(index) => runtime.object_property(index, &key).is_some(),
                            Value::Array(index) => {
                                key == "length"
                                    || key == "push"
                                    || runtime.arrays[index].properties.contains_key(&key)
                            }
                            _ => bail!("right operand of in must be an object"),
                        };
                        Value::Boolean(exists)
                    }
                    "<" => Value::Boolean(left.less_than(&right, false)),
                    "<=" => Value::Boolean(left.less_than(&right, true)),
                    ">" => Value::Boolean(right.less_than(&left, false)),
                    ">=" => Value::Boolean(right.less_than(&left, true)),
                    "+" => add(left, right),
                    "-" => Value::Number(left.as_number() - right.as_number()),
                    "*" => Value::Number(left.as_number() * right.as_number()),
                    "/" => Value::Number(left.as_number() / right.as_number()),
                    "%" => Value::Number(left.as_number() % right.as_number()),
                    _ => unreachable!(),
                };
            }
            Ok(left)
        }
        _ => unreachable!(),
    }
}

fn global(name: &str) -> Option<Value> {
    match name {
        "document" => Some(Value::Document),
        "Array" => Some(Value::ArrayConstructor),
        "Symbol" => Some(Value::SymbolConstructor),
        "Object" => Some(Value::ObjectConstructor),
        "require" => Some(Value::Require),
        "performance" => Some(Value::Performance),
        "Math" => Some(Value::Math),
        "Infinity" => Some(Value::Number(f64::INFINITY)),
        "NaN" => Some(Value::Number(f64::NAN)),
        "RegExp" => Some(Value::RegExpConstructor),
        "String" => Some(Value::StringConstructor),
        "Set" => Some(Value::CollectionConstructor(CollectionKind::Set)),
        "Map" => Some(Value::CollectionConstructor(CollectionKind::Map)),
        "WeakMap" => Some(Value::CollectionConstructor(CollectionKind::WeakMap)),
        "console" => Some(Value::Console),
        "Error" => Some(Value::ErrorConstructor),
        _ => None,
    }
}

fn unbound_identifier(node: Pair<'_, Rule>, runtime: &Runtime<'_>) -> bool {
    match node.as_rule() {
        Rule::identifier => {
            let name = node.as_str();
            !matches!(name, "this" | "undefined")
                && global(name).is_none()
                && runtime.defining_scope(name).is_none()
        }
        Rule::unary | Rule::postfix => {
            let mut parts = node.into_inner();
            match (parts.next(), parts.next()) {
                (Some(only), None) => unbound_identifier(only, runtime),
                _ => false,
            }
        }
        _ => false,
    }
}

fn delete_operand<'a>(
    operand: Pair<'a, Rule>,
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<bool> {
    let mut parts = operand.clone().into_inner();
    let first = parts.next().unwrap();
    if first.as_rule() != Rule::postfix {
        evaluate(operand, root, runtime)?;
        return Ok(true);
    }
    let mut target: Vec<_> = first.into_inner().collect();
    if target.len() == 1 && target[0].as_rule() == Rule::identifier {
        bail!("cannot delete an unqualified identifier");
    }
    let property = match target.pop() {
        Some(property)
            if matches!(
                property.as_rule(),
                Rule::named_member | Rule::computed_member
            ) =>
        {
            property
        }
        _ => {
            evaluate(operand, root, runtime)?;
            return Ok(true);
        }
    };
    let receiver = evaluate_postfix(target.into_iter(), root, runtime)?;
    let key = member_key(property, root, runtime)?;
    match receiver {
        Value::Object(index) => {
            if !runtime.objects[index].contains_key(&key) {
                return Ok(true);
            }
            if runtime.frozen_objects.contains(&index)
                || runtime
                    .descriptors
                    .get(&(index, key.clone()))
                    .map_or(false, |property| !property.configurable)
            {
                return Ok(false);
            }
            runtime.objects[index].shift_remove(&key);
            runtime.descriptors.remove(&(index, key));
        }
        Value::Array(index) => {
            if key == "length" {
                return Ok(false);
            }
            runtime.arrays[index].properties.shift_remove(&key);
        }
        Value::Function(index) => {
            if key == "prototype" {
                return Ok(false);
            }
            runtime.functions[index].properties.shift_remove(&key);
        }
        Value::Undefined | Value::Null => bail!("cannot delete property from null or undefined"),
        _ => {}
    }
    Ok(true)
}

fn instance_of(left: &Value, right: Value, runtime: &mut Runtime<'_>) -> Result<bool> {
    match right {
        Value::ArrayConstructor => Ok(matches!(left, Value::Array(_))),
        Value::ObjectConstructor => Ok(matches!(
            left,
            Value::Object(_)
                | Value::Array(_)
                | Value::Function(_)
                | Value::BoundFunction(_)
                | Value::Regex(_)
        )),
        Value::Function(index) => {
            let object = match left {
                Value::Object(index) => *index,
                _ => return Ok(false),
            };
            let prototype = match runtime.function_property(index, "prototype") {
                Value::Object(index) => index,
                _ => bail!("constructor prototype must be an object"),
            };
            let mut current = runtime.object_prototypes.get(&object).copied();
            while let Some(index) = current {
                if index == prototype {
                    return Ok(true);
                }
                current = runtime.object_prototypes.get(&index).copied();
            }
            Ok(false)
        }
        _ => bail!("right operand of instanceof is not a supported constructor"),
    }
}

fn member_key<'a>(
    part: Pair<'a, Rule>,
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<String> {
    let rule = part.as_rule();
    let key = part.into_inner().next().unwrap();
    match rule {
        Rule::named_member => Ok(key.as_str().into()),
        Rule::computed_member => match evaluate(key, root, runtime)? {
            Value::Symbol(..) => bail!("symbol properties are not yet supported"),
            value => Ok(value.into_text()),
        },
        _ => unreachable!(),
    }
}

fn evaluate_postfix<'a>(
    mut parts: impl Iterator<Item = Pair<'a, Rule>>,
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<Value> {
    let first = parts
        .next()
        .ok_or_else(|| anyhow!("missing property receiver"))?;
    let mut value = evaluate(first, root, runtime)?;
    let mut receiver = Value::Undefined;
    for part in parts {
        value = match part.as_rule() {
            Rule::arguments => {
                let position = part.as_span().start_pos();
                let arguments = part
                    .into_inner()
                    .map(|arg| evaluate(arg, root, runtime))
                    .collect::<Result<Vec<_>>>()?;
                let called_on = std::mem::replace(&mut receiver, Value::Undefined);
                invoke(value, called_on, arguments, root, runtime).with_context(|| {
                    let (line, column) = position.line_col();
                    format!("JavaScript call at {}:{}", line, column)
                })?
            }
            Rule::named_member | Rule::computed_member => {
                let key = member_key(part, root, runtime)?;
                receiver = value.clone();
                let own_function_property = match value {
                    Value::Function(index) => {
                        runtime.functions[index].properties.contains_key(&key)
                    }
                    _ => false,
                };
                if !own_function_property && value.type_name() == "function" {
                    match key.as_str() {
                        "bind" => {
                            value = Value::FunctionBind;
                            continue;
                        }
                        "call" => {
                            value = Value::FunctionCall;
                            continue;
                        }
                        _ => {}
                    }
                }
                match value {
                    Value::Console
                        if matches!(key.as_str(), "log" | "info" | "warn" | "error" | "debug") =>
                    {
                        Value::ConsoleLog
                    }
                    Value::Console => Value::Undefined,
                    Value::Performance if key == "now" => Value::PerformanceNow,
                    Value::Performance => Value::Undefined,
                    Value::Math => match key.as_str() {
                        "clz32" => Value::MathMethod(MathMethod::Clz32),
                        "log" => Value::MathMethod(MathMethod::Log),
                        "min" => Value::MathMethod(MathMethod::Min),
                        "random" => Value::MathMethod(MathMethod::Random),
                        "LN2" => Value::Number(std::f64::consts::LN_2),
                        _ => Value::Undefined,
                    },
                    Value::Number(_) if key == "toString" => Value::NumberToString,
                    Value::StringConstructor if key == "fromCharCode" => Value::StringFromCharCode,
                    Value::StringConstructor => Value::Undefined,
                    Value::String(_) if key == "slice" => Value::StringSlice,
                    Value::String(_) if key == "toLowerCase" => Value::StringToLowerCase,
                    Value::String(_) if key == "toUpperCase" => Value::StringToUpperCase,
                    Value::String(_) if key == "split" => Value::StringSplit,
                    Value::Collection(index) => {
                        let collection = &runtime.collections[index];
                        let kind = collection.kind;
                        match key.as_str() {
                            "size" if kind != CollectionKind::WeakMap => {
                                Value::Number(collection.entries.len() as f64)
                            }
                            "add" if kind == CollectionKind::Set => {
                                Value::CollectionMethod(CollectionMethod::Add)
                            }
                            "set" if kind != CollectionKind::Set => {
                                Value::CollectionMethod(CollectionMethod::Set)
                            }
                            "get" if kind != CollectionKind::Set => {
                                Value::CollectionMethod(CollectionMethod::Get)
                            }
                            "has" => Value::CollectionMethod(CollectionMethod::Has),
                            "delete" => Value::CollectionMethod(CollectionMethod::Delete),
                            "clear" if kind != CollectionKind::WeakMap => {
                                Value::CollectionMethod(CollectionMethod::Clear)
                            }
                            "forEach" if kind != CollectionKind::WeakMap => {
                                Value::CollectionMethod(CollectionMethod::ForEach)
                            }
                            _ => Value::Undefined,
                        }
                    }
                    Value::CollectionConstructor(_) => Value::Undefined,
                    Value::BoundFunction(_) => Value::Undefined,
                    Value::Array(_)
                        if key == "hasOwnProperty" && !runtime.own_property(&value, &key)? =>
                    {
                        Value::HasOwnProperty
                    }
                    Value::Array(index) => runtime.arrays[index].get(&key),
                    Value::ArrayConstructor if key == "isArray" => Value::ArrayIsArray,
                    Value::ArrayConstructor => Value::Undefined,
                    Value::ObjectConstructor => match key.as_str() {
                        "assign" => Value::ObjectMethod(ObjectMethod::Assign),
                        "freeze" => Value::ObjectMethod(ObjectMethod::Freeze),
                        "defineProperty" => Value::ObjectMethod(ObjectMethod::DefineProperty),
                        "getOwnPropertyDescriptor" => {
                            Value::ObjectMethod(ObjectMethod::GetOwnPropertyDescriptor)
                        }
                        "prototype" => runtime.object_prototype(),
                        _ => Value::Undefined,
                    },
                    Value::SymbolConstructor => match key.as_str() {
                        "for" => Value::SymbolFor,
                        "keyFor" => Value::SymbolKeyFor,
                        "iterator" => Value::Symbol(0, Some("Symbol.iterator".into())),
                        "toStringTag" => Value::Symbol(1, Some("Symbol.toStringTag".into())),
                        _ => Value::Undefined,
                    },
                    Value::Symbol(_, description) if key == "description" => {
                        description.map_or(Value::Undefined, Value::String)
                    }
                    Value::Regex(index) => {
                        let regex = &runtime.regexes[index];
                        match key.as_str() {
                            "test" => Value::RegExpTest,
                            "lastIndex" => Value::Number(regex.last_index as f64),
                            "source" => Value::String(regex.pattern.clone()),
                            "global" => Value::Boolean(regex.global),
                            _ => Value::Undefined,
                        }
                    }
                    Value::String(_) if key == "replace" => Value::StringReplace,
                    Value::String(text) if key == "length" => {
                        Value::Number(text.encode_utf16().count() as f64)
                    }
                    Value::String(text) => ArrayValue::index(&key)
                        .and_then(|index| text.encode_utf16().nth(index as usize))
                        .map_or(Value::Undefined, |unit| {
                            Value::String(String::from_utf16_lossy(&[unit]))
                        }),
                    Value::Number(_) | Value::Boolean(_) => Value::Undefined,
                    Value::Document if key == "getElementById" => Value::GetElementById,
                    Value::Document => Value::Undefined,
                    Value::Element(id) if key == "textContent" => {
                        let element = find_by_id(root, &id).ok_or_else(|| {
                            anyhow!("element {:?} is no longer in the document", id)
                        })?;
                        let mut text = String::new();
                        collect_text(element, &mut text);
                        Value::String(text)
                    }
                    Value::Element(_) if key == "nodeType" => Value::Number(1.0),
                    Value::Element(_) if key == "addEventListener" => Value::AddEventListener,
                    Value::Element(_) => Value::Undefined,
                    Value::Function(_)
                        if key == "hasOwnProperty" && !runtime.own_property(&value, &key)? =>
                    {
                        Value::HasOwnProperty
                    }
                    Value::Function(index) => runtime.function_property(index, &key),
                    Value::Object(index) => read_object_property(index, &key, root, runtime)?,
                    other => bail!("cannot read property {:?} from {}", key, other.type_name()),
                }
            }
            _ => unreachable!(),
        };
    }
    Ok(value)
}

fn number_to_radix(number: f64, radix: u32) -> String {
    if radix == 10 || !number.is_finite() || number == 0.0 {
        return Value::Number(number).into_text();
    }
    let radix_float = f64::from(radix);
    let digit = |number| char::from_digit(number, radix).unwrap();
    let mut integer = number.abs().trunc();
    let mut digits = Vec::new();
    while integer >= 1.0 {
        digits.push(digit((integer % radix_float) as u32));
        integer = (integer / radix_float).floor();
    }
    if digits.is_empty() {
        digits.push('0');
    }
    if number.is_sign_negative() {
        digits.push('-');
    }
    let mut output: String = digits.into_iter().rev().collect();
    let mut fraction = number.abs().fract();
    if fraction > 0.0 {
        output.push('.');
        for _ in 0..64 {
            fraction *= radix_float;
            output.push(digit(fraction.floor().min(radix_float - 1.0) as u32));
            fraction = fraction.fract();
            if fraction == 0.0 {
                break;
            }
        }
    }
    output
}

fn make_error(arguments: Vec<Value>, runtime: &mut Runtime<'_>) -> Value {
    let message = match arguments.into_iter().next() {
        None | Some(Value::Undefined) => String::new(),
        Some(message) => message.into_text(),
    };
    let id = runtime.objects.len();
    runtime.objects.push(IndexMap::from_iter([
        ("name".into(), Value::String("Error".into())),
        ("message".into(), Value::String(message)),
    ]));
    Value::Object(id)
}

fn invoke<'a>(
    value: Value,
    called_on: Value,
    arguments: Vec<Value>,
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<Value> {
    Ok(match value {
        Value::MathMethod(method) => {
            let first = arguments.first().cloned().unwrap_or(Value::Undefined);
            let number = match method {
                MathMethod::Clz32 => f64::from((first.to_int32() as u32).leading_zeros()),
                MathMethod::Log => first.as_number().ln(),
                MathMethod::Min => {
                    arguments
                        .iter()
                        .map(Value::as_number)
                        .fold(f64::INFINITY, |min, next| {
                            if min.is_nan() || next.is_nan() {
                                f64::NAN
                            } else if next == 0.0 && min == 0.0 && next.is_sign_negative() {
                                next
                            } else {
                                min.min(next)
                            }
                        })
                }
                MathMethod::Random => {
                    let state = &mut runtime.random_state;
                    *state ^= *state << 13;
                    *state ^= *state >> 7;
                    *state ^= *state << 17;
                    (*state >> 11) as f64 / 9_007_199_254_740_992.0
                }
            };
            Value::Number(number)
        }
        Value::NumberToString => {
            let number = match called_on {
                Value::Number(number) => number,
                _ => bail!("Number.toString requires a number receiver"),
            };
            let radix = match arguments.first() {
                None | Some(Value::Undefined) => 10.0,
                Some(value) => value.as_number().trunc(),
            };
            if !(2.0..=36.0).contains(&radix) {
                bail!("invalid number radix");
            }
            Value::String(number_to_radix(number, radix as u32))
        }
        Value::CollectionMethod(method) => {
            let index = match called_on {
                Value::Collection(index) => index,
                _ => bail!("collection method requires a collection receiver"),
            };
            let mut arguments = arguments.into_iter();
            let key = arguments.next().unwrap_or(Value::Undefined);
            if method == CollectionMethod::ForEach {
                let this_arg = arguments.next().unwrap_or(Value::Undefined);
                let entries = runtime.collections[index].entries.clone();
                if key.type_name() != "function" {
                    bail!("forEach requires a callback");
                }
                for (entry_key, value) in entries {
                    invoke(
                        key.clone(),
                        this_arg.clone(),
                        vec![value, entry_key, Value::Collection(index)],
                        root,
                        runtime,
                    )?;
                }
                return Ok(Value::Undefined);
            }
            let collection = &mut runtime.collections[index];
            match method {
                CollectionMethod::Add if collection.kind == CollectionKind::Set => {
                    collection.insert(key.clone(), key)?;
                    Value::Collection(index)
                }
                CollectionMethod::Set if collection.kind != CollectionKind::Set => {
                    collection.insert(key, arguments.next().unwrap_or(Value::Undefined))?;
                    Value::Collection(index)
                }
                CollectionMethod::Get if collection.kind != CollectionKind::Set => collection
                    .position(&key)
                    .map_or(Value::Undefined, |position| {
                        collection.entries[position].1.clone()
                    }),
                CollectionMethod::Has => Value::Boolean(collection.position(&key).is_some()),
                CollectionMethod::Delete => {
                    Value::Boolean(collection.position(&key).map_or(false, |position| {
                        collection.entries.remove(position);
                        true
                    }))
                }
                CollectionMethod::Clear if collection.kind != CollectionKind::WeakMap => {
                    collection.entries.clear();
                    Value::Undefined
                }
                _ => bail!("incompatible collection method"),
            }
        }
        Value::StringSplit => {
            let text = match called_on {
                Value::String(text) => text,
                _ => bail!("String.split requires a string receiver"),
            };
            let limit = match arguments.get(1) {
                None | Some(Value::Undefined) => usize::MAX,
                Some(value) => value.to_int32() as u32 as usize,
            };
            let values = match arguments.first() {
                None | Some(Value::Undefined) => {
                    if limit == 0 {
                        Vec::new()
                    } else {
                        vec![Value::String(text)]
                    }
                }
                Some(Value::Regex(_)) => bail!("regular expression split is not supported"),
                Some(separator) => {
                    let separator = separator.clone().into_text();
                    if separator.is_empty() {
                        text.encode_utf16()
                            .take(limit)
                            .map(|unit| Value::String(String::from_utf16_lossy(&[unit])))
                            .collect()
                    } else {
                        text.split(&separator)
                            .take(limit)
                            .map(|part| Value::String(part.into()))
                            .collect()
                    }
                }
            };
            runtime.array_from_values(values)?
        }
        Value::StringToUpperCase => match called_on {
            Value::String(text) => Value::String(text.to_uppercase()),
            _ => bail!("toUpperCase requires a string receiver"),
        },
        Value::StringToLowerCase => match called_on {
            Value::String(text) => Value::String(text.to_lowercase()),
            _ => bail!("toLowerCase requires a string receiver"),
        },
        Value::StringSlice => {
            let text = match called_on {
                Value::String(text) => text,
                _ => bail!("String.slice requires a string receiver"),
            };
            let units: Vec<_> = text.encode_utf16().collect();
            let length = units.len() as f64;
            let offset = |value: &Value| {
                let number = value.as_number().trunc();
                (if number < 0.0 {
                    length + number
                } else {
                    number
                })
                .clamp(0.0, length) as usize
            };
            let start = arguments.first().map_or(0, offset);
            let end = match arguments.get(1) {
                None | Some(Value::Undefined) => units.len(),
                Some(value) => offset(value),
            };
            Value::String(String::from_utf16_lossy(&units[start..end.max(start)]))
        }
        Value::PerformanceNow => Value::Number(runtime.started.elapsed().as_secs_f64() * 1000.0),
        Value::Require => {
            let name = match arguments.first() {
                Some(Value::String(name)) => name,
                _ => bail!("require expects a module name"),
            };
            let index = runtime.modules.get(name).ok_or_else(|| {
                anyhow!("CommonJS module {:?} must be loaded before require", name)
            })?;
            runtime.objects[*index]["exports"].clone()
        }
        Value::ConsoleLog => {
            let mut message = arguments
                .into_iter()
                .map(Value::into_text)
                .collect::<Vec<_>>()
                .join(" ");
            message.retain(|ch| !ch.is_control() || ch == '\t');
            eprintln!("{}", message);
            Value::Undefined
        }
        Value::ErrorConstructor => make_error(arguments, runtime),
        Value::FunctionBind | Value::FunctionCall => {
            if called_on.type_name() != "function" {
                bail!("function method requires a callable receiver");
            }
            let mut arguments = arguments.into_iter();
            let receiver = arguments.next().unwrap_or(Value::Undefined);
            let arguments = arguments.collect();
            if value == Value::FunctionBind {
                let index = runtime.bound_functions.len();
                runtime
                    .bound_functions
                    .push((called_on, receiver, arguments));
                Value::BoundFunction(index)
            } else {
                return invoke(called_on, receiver, arguments, root, runtime);
            }
        }
        Value::BoundFunction(index) => {
            let (target, receiver, mut bound_arguments) = runtime.bound_functions[index].clone();
            bound_arguments.extend(arguments);
            return invoke(target, receiver, bound_arguments, root, runtime);
        }
        Value::Function(index) => call(index, arguments, called_on, root, runtime)?,
        Value::ObjectMethod(method) => call_object_method(method, arguments, root, runtime)?,
        Value::SymbolConstructor => {
            let description = match arguments.into_iter().next() {
                None | Some(Value::Undefined) => None,
                Some(Value::Symbol(..)) => bail!("cannot convert a Symbol to a string"),
                Some(value) => Some(value.into_text()),
            };
            runtime.new_symbol(description)
        }
        Value::SymbolFor => {
            let key = arguments.into_iter().next().unwrap_or(Value::Undefined);
            if matches!(key, Value::Symbol(..)) {
                bail!("cannot convert a Symbol to a string");
            }
            runtime.registered_symbol(key.into_text())
        }
        Value::SymbolKeyFor => match arguments.first() {
            Some(Value::Symbol(id, Some(key))) if runtime.symbol_registry.get(key) == Some(id) => {
                Value::String(key.clone())
            }
            Some(Value::Symbol(..)) => Value::Undefined,
            _ => bail!("Symbol.keyFor requires a symbol"),
        },
        Value::HasOwnProperty => {
            let key = arguments
                .into_iter()
                .next()
                .unwrap_or(Value::Undefined)
                .into_text();
            Value::Boolean(runtime.own_property(&called_on, &key)?)
        }
        Value::ArrayIsArray => Value::Boolean(matches!(arguments.first(), Some(Value::Array(_)))),
        Value::StringConstructor => Value::String(
            arguments
                .into_iter()
                .next()
                .map_or_else(String::new, Value::into_text),
        ),
        Value::StringFromCharCode => {
            let units: Vec<_> = arguments
                .iter()
                .map(|value| value.to_int32() as u16)
                .collect();
            Value::String(String::from_utf16_lossy(&units))
        }
        Value::RegExpConstructor => runtime.regexp_constructor(arguments, false)?,
        Value::RegExpTest => {
            let index = match called_on {
                Value::Regex(index) => index,
                _ => bail!("RegExp.test requires a regular expression receiver"),
            };
            let text = arguments
                .into_iter()
                .next()
                .unwrap_or(Value::Undefined)
                .into_text();
            let regex = &mut runtime.regexes[index];
            let matches = if regex.global {
                let mut units = 0;
                let start = text
                    .char_indices()
                    .find_map(|(byte, character)| {
                        if units >= regex.last_index {
                            Some(byte)
                        } else {
                            units += character.len_utf16();
                            None
                        }
                    })
                    .or_else(|| (units == regex.last_index).then_some(text.len()));
                let found = start.and_then(|start| regex.compiled.find_at(&text, start));
                regex.last_index =
                    found.map_or(0, |found| text[..found.end()].encode_utf16().count());
                found.is_some()
            } else {
                regex.compiled.is_match(&text)
            };
            Value::Boolean(matches)
        }
        Value::ArrayConstructor => runtime.array_constructor(arguments)?,
        Value::ArrayConcat => {
            if !matches!(called_on, Value::Array(_)) {
                bail!("concat requires an array receiver");
            }
            let mut result = ArrayValue {
                length: 0,
                properties: IndexMap::new(),
            };
            for value in std::iter::once(called_on).chain(arguments) {
                match value {
                    Value::Array(index) => {
                        let array = &runtime.arrays[index];
                        let offset = result.length;
                        result.length = offset
                            .checked_add(array.length)
                            .ok_or_else(|| anyhow!("invalid array length"))?;
                        for (key, value) in &array.properties {
                            if let Some(index) = ArrayValue::index(key) {
                                result
                                    .properties
                                    .insert((offset + index).to_string(), value.clone());
                            }
                        }
                    }
                    other => {
                        if result.length == u32::MAX {
                            bail!("invalid array length");
                        }
                        result.set(result.length.to_string(), other)?;
                    }
                }
            }
            let index = runtime.arrays.len();
            runtime.arrays.push(result);
            Value::Array(index)
        }
        Value::ArrayPush => match called_on {
            Value::Array(index) => {
                let array = &mut runtime.arrays[index];
                let count = u32::try_from(arguments.len()).context("invalid array length")?;
                array
                    .length
                    .checked_add(count)
                    .ok_or_else(|| anyhow!("invalid array length"))?;
                for argument in arguments {
                    array.set(array.length.to_string(), argument)?;
                }
                Value::Number(f64::from(array.length))
            }
            _ => bail!("push requires an array receiver"),
        },
        Value::StringReplace => match called_on {
            Value::String(text) => replace_string(text, arguments, root, runtime)?,
            _ => bail!("replace requires a string receiver"),
        },
        Value::GetElementById if called_on == Value::Document => {
            let id = arguments
                .into_iter()
                .next()
                .unwrap_or(Value::Undefined)
                .into_text();
            if find_by_id(root, &id).is_some() {
                Value::Element(id)
            } else {
                Value::Null
            }
        }
        Value::AddEventListener => {
            let id = match called_on {
                Value::Element(id) => id,
                _ => bail!("addEventListener requires an element receiver"),
            };
            let mut arguments = arguments.into_iter();
            let event_type = arguments.next().unwrap_or(Value::Undefined).into_text();
            match arguments.next() {
                Some(Value::Function(callback)) => {
                    let duplicate = runtime.listeners.iter().any(|listener| {
                        listener.element_id == id
                            && listener.event_type == event_type
                            && listener.callback == callback
                    });
                    if !duplicate {
                        runtime.listeners.push(Listener {
                            element_id: id,
                            event_type,
                            callback,
                        });
                    }
                }
                Some(Value::Null) => {}
                _ => bail!("addEventListener requires a function or null"),
            }
            Value::Undefined
        }
        Value::GetElementById => bail!("getElementById requires a document receiver"),
        _ => bail!("value is not callable"),
    })
}

fn read_object_property<'a>(
    index: usize,
    key: &str,
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<Value> {
    if let Some(owner) = runtime.property_owner(index, key) {
        if let Some(getter) = runtime
            .descriptors
            .get(&(owner, key.into()))
            .and_then(|property| property.getter)
        {
            return call(getter, Vec::new(), Value::Object(index), root, runtime);
        }
        return Ok(runtime.objects[owner][key].clone());
    }
    Ok(if key == "hasOwnProperty" {
        Value::HasOwnProperty
    } else {
        Value::Undefined
    })
}

fn call_object_method<'a>(
    method: ObjectMethod,
    arguments: Vec<Value>,
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<Value> {
    let mut arguments = arguments.into_iter();
    let target = arguments.next().unwrap_or(Value::Undefined);
    let object = match target {
        Value::Object(index) => index,
        other if method == ObjectMethod::Freeze => return Ok(other),
        Value::Null | Value::Undefined => bail!("Object method requires an object"),
        _ => bail!("Object method currently requires a plain object"),
    };
    match method {
        ObjectMethod::Freeze => {
            runtime.frozen_objects.insert(object);
        }
        ObjectMethod::Assign => {
            for source in arguments {
                let source = match source {
                    Value::Object(index) => index,
                    Value::Null | Value::Undefined => continue,
                    _ => bail!("Object.assign source currently requires a plain object"),
                };
                let keys: Vec<_> = runtime.objects[source]
                    .keys()
                    .filter(|key| {
                        !runtime
                            .descriptors
                            .get(&(source, (*key).clone()))
                            .map_or(false, |descriptor| !descriptor.enumerable)
                            && !(*key == "constructor"
                                && runtime.default_prototypes.contains(&source))
                    })
                    .cloned()
                    .collect();
                for key in keys {
                    let value = read_object_property(source, &key, root, runtime)?;
                    runtime.write_property(object, key, value)?;
                }
            }
        }
        ObjectMethod::DefineProperty => {
            let key = arguments.next().unwrap_or(Value::Undefined).into_text();
            let descriptor = match arguments.next() {
                Some(Value::Object(index)) => &runtime.objects[index],
                _ => bail!("property descriptor must be an object"),
            };
            if runtime.frozen_objects.contains(&object)
                || runtime
                    .descriptors
                    .get(&(object, key.clone()))
                    .map_or(false, |old| !old.configurable)
            {
                bail!("property {:?} cannot be redefined", key);
            }
            let getter = match descriptor.get("get") {
                Some(Value::Function(index)) => Some(*index),
                Some(Value::Undefined) | None => None,
                _ => bail!("property getter must be a function"),
            };
            if descriptor.contains_key("set")
                || getter.is_some()
                    && (descriptor.contains_key("value") || descriptor.contains_key("writable"))
            {
                bail!("unsupported property descriptor");
            }
            let value = descriptor.get("value").cloned().unwrap_or(Value::Undefined);
            let flag = |name| descriptor.get(name).map_or(false, Value::is_truthy);
            let metadata = PropertyDescriptor {
                enumerable: flag("enumerable"),
                writable: flag("writable"),
                configurable: flag("configurable"),
                getter,
            };
            runtime.objects[object].insert(key.clone(), value);
            runtime.descriptors.insert((object, key), metadata);
        }
        ObjectMethod::GetOwnPropertyDescriptor => {
            let key = arguments.next().unwrap_or(Value::Undefined).into_text();
            let value = match runtime.objects[object].get(&key) {
                Some(value) => value.clone(),
                None => return Ok(Value::Undefined),
            };
            let frozen = runtime.frozen_objects.contains(&object);
            let descriptor = runtime.descriptors.get(&(object, key));
            let mut result = IndexMap::from_iter([
                (
                    "enumerable".into(),
                    Value::Boolean(descriptor.map_or(true, |property| property.enumerable)),
                ),
                (
                    "configurable".into(),
                    Value::Boolean(
                        !frozen && descriptor.map_or(true, |property| property.configurable),
                    ),
                ),
            ]);
            if let Some(getter) = descriptor.and_then(|property| property.getter) {
                result.insert("get".into(), Value::Function(getter));
                result.insert("set".into(), Value::Undefined);
            } else {
                result.insert("value".into(), value);
                result.insert(
                    "writable".into(),
                    Value::Boolean(
                        !frozen && descriptor.map_or(true, |property| property.writable),
                    ),
                );
            }
            let index = runtime.objects.len();
            runtime.objects.push(result);
            return Ok(Value::Object(index));
        }
    }
    Ok(Value::Object(object))
}

fn replace_string<'a>(
    text: String,
    arguments: Vec<Value>,
    root: &mut Element,
    runtime: &mut Runtime<'a>,
) -> Result<Value> {
    let mut arguments = arguments.into_iter();
    let search = arguments.next().unwrap_or(Value::Undefined);
    let replacement = arguments.next().unwrap_or(Value::Undefined);
    let (compiled, limit) = match search {
        Value::Regex(index) => {
            let regex = &runtime.regexes[index];
            (
                regex.compiled.clone(),
                if regex.global { usize::MAX } else { 1 },
            )
        }
        other => (regex::Regex::new(&regex::escape(&other.into_text()))?, 1),
    };
    let mut output = String::new();
    let mut previous_end = 0;
    for captures in compiled.captures_iter(&text).take(limit) {
        let found = captures.get(0).unwrap();
        output.push_str(&text[previous_end..found.start()]);
        match &replacement {
            Value::Function(callback) => {
                let mut args: Vec<_> = captures
                    .iter()
                    .map(|capture| match capture {
                        Some(value) => Value::String(value.as_str().into()),
                        None => Value::Undefined,
                    })
                    .collect();
                args.push(Value::Number(
                    text[..found.start()].encode_utf16().count() as f64
                ));
                args.push(Value::String(text.clone()));
                output
                    .push_str(&call(*callback, args, Value::Undefined, root, runtime)?.into_text());
            }
            value => {
                let replacement = value.clone().into_text();
                if replacement.contains('$') {
                    bail!("replacement string substitution patterns are not supported");
                }
                output.push_str(&replacement);
            }
        }
        previous_end = found.end();
    }
    output.push_str(&text[previous_end..]);
    Ok(Value::String(output))
}

fn decode_string(source: &str) -> Result<String> {
    let mut value = String::new();
    let mut chars = source[1..source.len() - 1].chars();
    while let Some(character) = chars.next() {
        value.push(match character {
            '\\' => match chars.next().unwrap() {
                'n' => '\n',
                'r' => '\r',
                't' => '\t',
                escaped @ ('\\' | '\'' | '"') => escaped,
                kind @ ('u' | 'x') => {
                    let digits = if kind == 'u' { 4 } else { 2 };
                    let mut codepoint = 0;
                    for _ in 0..digits {
                        let digit = chars
                            .next()
                            .and_then(|character| character.to_digit(16))
                            .ok_or_else(|| anyhow!("invalid hexadecimal string escape"))?;
                        codepoint = codepoint * 16 + digit;
                    }
                    if (0xD800..=0xDBFF).contains(&codepoint) {
                        if chars.next() != Some('\\') || chars.next() != Some('u') {
                            bail!("unpaired high surrogate in string escape");
                        }
                        let mut low = 0;
                        for _ in 0..4 {
                            low = low * 16
                                + chars
                                    .next()
                                    .and_then(|character| character.to_digit(16))
                                    .ok_or_else(|| anyhow!("invalid hexadecimal string escape"))?;
                        }
                        if !(0xDC00..=0xDFFF).contains(&low) {
                            bail!("invalid low surrogate in string escape");
                        }
                        codepoint = 0x10000 + ((codepoint - 0xD800) << 10) + (low - 0xDC00);
                    }
                    char::from_u32(codepoint)
                        .ok_or_else(|| anyhow!("invalid Unicode string escape"))?
                }
                escape => bail!("unsupported string escape: \\{}", escape),
            },
            character => character,
        });
    }
    Ok(value)
}

fn collect_text(element: &Element, text: &mut String) {
    if element.element_data.name == ElementType::Text {
        text.push_str(&element.element_data.text);
    }
    for child in &element.children {
        collect_text(child, text);
    }
}

fn find_by_id<'a>(element: &'a Element, id: &str) -> Option<&'a Element> {
    if !id.is_empty() && element.element_data.id == id {
        return Some(element);
    }
    element
        .children
        .iter()
        .find_map(|child| find_by_id(child, id))
}

fn find_by_id_mut<'a>(element: &'a mut Element, id: &str) -> Option<&'a mut Element> {
    if !id.is_empty() && element.element_data.id == id {
        return Some(element);
    }
    element
        .children
        .iter_mut()
        .find_map(|child| find_by_id_mut(child, id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn executes_inline_scripts_in_document_order() {
        let mut root = crate::html::parse_nodes(
            r#"<div><p id="target">Old</p><script>const prefix = "A<";</script><script>
            document.getElementById("target").textContent = prefix + "B";
            </script></div>"#,
        );
        run_scripts(&mut root).unwrap();
        assert_eq!(root.children.len(), 1);
        assert_eq!(root.children[0].children[0].element_data.text, "A<B");
    }

    #[test]
    fn reports_missing_elements() {
        let mut root = crate::html::parse_nodes(
            r#"<div><script>document.getElementById("missing").textContent = "text";</script></div>"#,
        );
        assert!(run_scripts(&mut root)
            .unwrap_err()
            .chain()
            .any(|cause| cause.to_string().contains("returned null")));
    }
}

#[cfg(test)]
#[test]
fn branch_scopes_shadow_bindings_and_skip_the_unselected_branch() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        let count = 1;
        if (1 === "1") {
            document.getElementById("missing").textContent = "unreachable";
        } else if (count <= 1 === true) {
            const count = 3;
            document.getElementById("out").textContent = count;
        }
        count = count + 1;
        if (count !== 2) {
            document.getElementById("missing").textContent = "unreachable";
        }
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(root.children[0].children[0].element_data.text, "3");
}

#[cfg(test)]
#[test]
fn object_properties_share_identity_and_hold_callable_values() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        function label(value) { return "Count: " + value; }
        const props = { state: { count: 1 }, label: label };
        const alias = props.state;
        alias["count"] = 3;
        if (alias !== props.state) { missing(); }
        document.getElementById("out").textContent = props["label"](props.state.count);
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(root.children[0].children[0].element_data.text, "Count: 3");
}

#[cfg(test)]
#[test]
fn document_method_returns_an_element_with_readable_and_writable_text() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"><span>old</span> text</p><script>
        const node = document["getElementById"]("out");
        if (document.getElementById("missing") !== null) { missing(); }
        function update() { this.node.textContent = this.node.textContent + "!"; }
        const component = { node: node, update: update };
        component.update();
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(root.children[0].children[0].element_data.text, "old text!");
}

#[cfg(test)]
#[test]
fn function_expression_can_export_a_closure_with_a_global_guard() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        const exports = {};
        (function (exports) {
            const base = typeof missing === "undefined" ? 2 : missing;
            exports.count = function step(n) {
                return n ? 1 + step(n - 1) : base;
            };
        })(exports);
        </script><script>
        document.getElementById("out").textContent = exports.count(3);
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(root.children[0].children[0].element_data.text, "5");
}

#[cfg(test)]
#[test]
fn nested_assignments_return_the_assigned_value_and_var_uses_function_scope() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        function count() {
            var state = {}, result;
            if (true) {
                var initial = 4;
                result = (state.count = initial, state.count + 1);
            }
            var result;
            return result + state.count;
        }
        document.getElementById("out").textContent = count();
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(root.children[0].children[0].element_data.text, "9");
}

#[cfg(test)]
#[test]
fn catches_thrown_objects_and_runs_finally_before_returning() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        let steps = "";
        function getLabel() {
            try {
                throw { label: "caught" };
            } catch (error) {
                if (null == void 0) return error.label;
            } finally {
                steps = steps + "finally";
            }
        }
        document.getElementById("out").textContent = getLabel() + " " + steps;
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(
        root.children[0].children[0].element_data.text,
        "caught finally"
    );
}

#[cfg(test)]
#[test]
fn switch_matches_strictly_and_falls_through_without_evaluating_later_labels() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        let text = "";
        function label() { text = text + "label"; return 3; }
        switch (2) {
            case "2": text = text + "wrong"; break;
            default: text = text + "default";
            case 2: text = text + "matched";
            case label(): text = text + " next"; break;
        }
        switch (4) {
            case 3: text = text + "wrong"; break;
            default: text = text + " fallback";
        }
        document.getElementById("out").textContent = text;
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(
        root.children[0].children[0].element_data.text,
        "matched next fallback"
    );
}

#[cfg(test)]
#[test]
fn global_regex_replacement_calls_javascript_for_each_match() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        const escapes = { "=": "=0", ":": "=2" };
        const result = "a=b:c".replace(/[=:]/g, function (token, offset) {
            return escapes[token] + offset;
        });
        document.getElementById("out").textContent = result + "/".replace(/\//g, "-") + (8 / 2);
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(
        root.children[0].children[0].element_data.text,
        "a=01b=23c-4"
    );
}

#[cfg(test)]
#[test]
fn loops_run_update_after_continue_and_preserve_update_expression_values() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        let total = 0;
        for (var i = 0; i < 5; i++) {
            if (i === 1) continue;
            if (i === 4) break;
            total += i;
        }
        do { total++; } while (false);
        while (i < 6) { ++i; }
        document.getElementById("out").textContent = total++ + "/" + total + "/" + i;
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(root.children[0].children[0].element_data.text, "6/7/6");
}

#[cfg(test)]
#[test]
fn arrays_preserve_identity_and_update_length_for_sparse_indices() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        const items = [1, 2,];
        const alias = items;
        alias[4] = 9;
        const extended = items.length;
        items.length = 2;
        const length = alias.push(3);
        const empty = Array(4);
        if (Array.isArray(items) && !Array.isArray({}) && !("4" in items) && "length" in items) {
            document.getElementById("out").textContent = extended + "/" + length + "/" + items[2] + "/" + empty.length;
        }
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(root.children[0].children[0].element_data.text, "5/3/3/4");
}

#[cfg(test)]
#[test]
fn constructors_use_their_prototype_and_can_return_a_replacement_object() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        function Counter(value) { this.value = value; return 100; }
        Counter.prototype.label = function () { return "Count " + this.value; };
        function Override() { return { value: 7 }; }
        const namespaces = { Counter: Counter };
        const counter = new namespaces.Counter(3);
        const override = new Override();
        const list = new Array(2);
        if ("label" in counter && counter.constructor === Counter) {
            document.getElementById("out").textContent = counter.label() + "/" + override.value + "/" + list.length;
        }
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(
        root.children[0].children[0].element_data.text,
        "Count 3/7/2"
    );
}

#[cfg(test)]
#[test]
fn for_in_enumerates_numeric_then_inserted_keys_and_inherited_keys() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        function Item() { this.z = 1; this[10] = 1; this[2] = 1; this.a = 1; }
        Item.prototype.extra = true;
        const item = new Item();
        let keys = "";
        for (const key in item) {
            keys += item.hasOwnProperty(key) ? key + "," : "(" + key + ")";
        }
        document.getElementById("out").textContent = keys;
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(
        root.children[0].children[0].element_data.text,
        "2,10,z,a,(extra)"
    );
}

#[cfg(test)]
#[test]
fn labelled_break_crosses_nested_loops_and_runs_finally() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        let result = "";
        const counts = { left: 1e1 };
        if (counts.left++ !== 10 || counts.left !== 11) { missing(); }
        outer: {
            while (true) {
                try { break outer; }
                finally { result += "finally"; }
            }
            result += " unreachable";
        }
        document.getElementById("out").textContent = result + " after";
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(
        root.children[0].children[0].element_data.text,
        "finally after"
    );
}

#[cfg(test)]
#[test]
fn registered_symbols_share_identity_but_local_and_well_known_symbols_do_not() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        const key = "react.transitional.element";
        const first = Symbol.for(key);
        const local = Symbol(key);
        if (typeof Symbol === "function" && typeof first === "symbol" &&
            first === Symbol.for(key) && first !== local &&
            local !== Symbol(key) && Symbol.keyFor(local) === undefined &&
            Symbol.iterator === Symbol.iterator &&
            Symbol.iterator !== Symbol.for("Symbol.iterator")) {
            document.getElementById("out").textContent = Symbol.keyFor(first) + "/" + local.description;
        }
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(
        root.children[0].children[0].element_data.text,
        "react.transitional.element/react.transitional.element"
    );
}

#[cfg(test)]
#[test]
fn object_descriptors_and_assign_preserve_getters_and_own_enumerability() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        const props = { count: 2 };
        Object.defineProperty(props, "label", { get: function () { return this.count + 1; }, enumerable: true });
        Object.defineProperty(props, "hidden", { value: 99 });
        const copied = Object.freeze(Object.assign({}, props));
        const descriptor = Object.getOwnPropertyDescriptor(copied, "label");
        if (!copied.hasOwnProperty("hidden") && descriptor.writable === false &&
            typeof Object.prototype.hasOwnProperty === "function") {
            document.getElementById("out").textContent = copied.label;
        }
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(root.children[0].children[0].element_data.text, "3");
    let mut invalid = crate::html::parse_nodes(
        r#"<div><script>const props = Object.freeze({ count: 1 }); props.count = 2;</script></div>"#,
    );
    assert!(run_scripts(&mut invalid)
        .unwrap_err()
        .chain()
        .any(|cause| cause.to_string().contains("read-only")));
}

#[cfg(test)]
#[test]
fn bound_calls_keep_the_original_receiver_and_prefix_arguments() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        function label(prefix, suffix) { return prefix + this.name + suffix; }
        const object = { name: "bound" };
        const f = label.bind(object, "<");
        const own = Object.prototype.hasOwnProperty;
        if (own.call(object, "name") && typeof console.warn === "function") {
            document.getElementById("out").textContent =
                f.call({ name: "wrong" }, ">") + "/" + Error("message").message;
        }
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(
        root.children[0].children[0].element_data.text,
        "<bound>/message"
    );
}

#[cfg(test)]
#[test]
fn bitwise_operators_use_signed_32_bit_values_and_javascript_precedence() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        let flags = 1 << 2 + 1;
        flags |= 3;
        flags &= ~2;
        if ((flags & 8) !== 0 && (2 & 1 === 1) === 0) {
            document.getElementById("out").textContent = flags + "/" + (-1 >>> 1) + "/" + (-4 >> 1);
        }
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(
        root.children[0].children[0].element_data.text,
        "9/2147483647/-2"
    );
}

#[cfg(test)]
#[test]
fn delete_removes_own_properties_and_leaves_array_holes_and_prototypes() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        function Item() { this.count = 2; }
        Item.prototype.count = 1;
        const item = new Item();
        const array = [1, 2];
        for (var i = 0; i < array.length; i++);
        if (i !== 2 || -8 % 5 !== -3) { missing(); }
        Object.defineProperty(item, "fixed", {value: 1});
        if (item instanceof Item && !(item instanceof Array) &&
            delete item.count && item.count === 1 &&
            delete array[0] && array.length === 2 && !(0 in array) &&
            !delete item.fixed) {
            document.getElementById("out").textContent = "ok";
        }
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(root.children[0].children[0].element_data.text, "ok");
}

#[cfg(test)]
#[test]
fn labelled_continue_updates_the_target_loop_and_skips_the_inner_tail() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        let text = "";
        outer: alias: for (let i = 0; i < 3; i++) {
            for (let j = 0; j < 3; j++) {
                if (j === 1) continue outer;
                text += i;
            }
            text += "unreachable";
        }
        document.getElementById("out").textContent = text;
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(root.children[0].children[0].element_data.text, "012");
}

#[cfg(test)]
#[test]
fn math_and_radix_methods_support_reactdom_style_identifiers() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        const key = Math.random().toString(36).slice(2);
        const bits = Math.clz32(1);
        if (key.length > 0 && Math.log(2) === Math.LN2) {
            document.getElementById("out").textContent =
                bits + "/" + Math.min(2, -1, 5) + "/" + (35).toString(36) + "/" + "abcd".slice(-3, -1);
        }
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(root.children[0].children[0].element_data.text, "31/-1/z/bc");
}

#[cfg(test)]
#[test]
fn collections_preserve_key_identity_and_deduplicate_nan() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        const key = {};
        const set = new Set("a a".split(" ").concat(["b"]));
        set.add(0 / 0).add(0 / 0);
        const map = new Map([[key, "first"], [{}, "different"]]);
        map.set(key, "updated");
        const weak = new WeakMap();
        weak.set(key, map);
        let result = "";
        set.forEach(function (value) { result += value; });
        if (set.delete("a") && !set.has("a") && weak.get(key) === map) {
            document.getElementById("out").textContent = result + "/" + map.get(key) + "/" + set.size;
        }
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(
        root.children[0].children[0].element_data.text,
        "abNaN/updated/2"
    );
}

#[cfg(test)]
#[test]
fn regexp_constructor_decodes_unicode_and_global_test_advances_last_index() {
    let mut root = crate::html::parse_nodes(
        r#"<div><p id="out"></p><script>
        const pattern = makePattern();
        function makePattern() { return new RegExp("[\u00C0-\u00D6]", "g"); }
        const text = "\uD83D\uDE00\u00C0";
        if (RegExp(pattern) === pattern && pattern.test(text) &&
            pattern.lastIndex === 3 && !pattern.test(text) && pattern.lastIndex === 0) {
            document.getElementById("out").textContent = String.fromCharCode(79, 75)[0].toLowerCase() + "k".toUpperCase().toLowerCase();
        }
        </script></div>"#,
    );
    run_scripts(&mut root).unwrap();
    assert_eq!(root.children[0].children[0].element_data.text, "ok");
}
