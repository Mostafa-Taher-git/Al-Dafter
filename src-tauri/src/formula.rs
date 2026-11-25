// Phase 3 — Safe deterministic formula engine (Part 8.2).
// Pure lexer, recursive-descent parser, and bounded AST evaluator.
// Never executes arbitrary JS, SQL, or Rust code.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

const MAX_DEPTH: usize = 32;
const MAX_TOKENS: usize = 512;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum FormulaValue {
    Null,
    Bool(bool),
    Number(f64),
    Text(String),
}

impl FormulaValue {
    pub fn to_json(&self) -> serde_json::Value {
        match self {
            FormulaValue::Null => serde_json::Value::Null,
            FormulaValue::Bool(b) => serde_json::Value::Bool(*b),
            FormulaValue::Number(n) => {
                serde_json::Number::from_f64(*n).map_or(serde_json::Value::Null, serde_json::Value::Number)
            }
            FormulaValue::Text(s) => serde_json::Value::String(s.clone()),
        }
    }

    pub fn from_json(value: &serde_json::Value) -> Self {
        match value {
            serde_json::Value::Null => FormulaValue::Null,
            serde_json::Value::Bool(b) => FormulaValue::Bool(*b),
            serde_json::Value::Number(n) => {
                n.as_f64().map_or(FormulaValue::Null, FormulaValue::Number)
            }
            serde_json::Value::String(s) => FormulaValue::Text(s.clone()),
            other => FormulaValue::Text(other.to_string()),
        }
    }

    pub fn is_truthy(&self) -> bool {
        match self {
            FormulaValue::Null => false,
            FormulaValue::Bool(b) => *b,
            FormulaValue::Number(n) => *n != 0.0 && !n.is_nan(),
            FormulaValue::Text(s) => !s.is_empty(),
        }
    }

    pub fn as_number(&self) -> Option<f64> {
        match self {
            FormulaValue::Number(n) => Some(*n),
            FormulaValue::Bool(b) => Some(if *b { 1.0 } else { 0.0 }),
            FormulaValue::Text(s) => s.trim().parse::<f64>().ok(),
            FormulaValue::Null => None,
        }
    }

    pub fn as_text(&self) -> String {
        match self {
            FormulaValue::Null => String::new(),
            FormulaValue::Bool(b) => b.to_string(),
            FormulaValue::Number(n) => {
                if n.fract() == 0.0 && n.abs() < 1e15 {
                    format!("{}", *n as i64)
                } else {
                    n.to_string()
                }
            }
            FormulaValue::Text(s) => s.clone(),
        }
    }
}

#[derive(Debug, Default)]
pub struct FormulaContext {
    pub props: BTreeMap<String, FormulaValue>,
    pub rollups: BTreeMap<String, FormulaValue>,
    pub now_ms: i64,
}

#[derive(Debug, Clone, PartialEq)]
enum Token {
    Number(f64),
    Str(String),
    Bool(bool),
    Null,
    Ident(String),
    Plus,
    Minus,
    Star,
    Slash,
    Percent,
    EqEq,
    NotEq,
    Lt,
    LtEq,
    Gt,
    GtEq,
    And,
    Or,
    Bang,
    LParen,
    RParen,
    Comma,
}

fn tokenize(input: &str) -> Result<Vec<Token>, String> {
    let mut tokens = Vec::new();
    let chars: Vec<char> = input.chars().collect();
    let mut i = 0;

    while i < chars.len() {
        if tokens.len() >= MAX_TOKENS {
            return Err("formula exceeds maximum token limit".into());
        }
        let c = chars[i];
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        match c {
            '+' => {
                tokens.push(Token::Plus);
                i += 1;
            }
            '-' => {
                tokens.push(Token::Minus);
                i += 1;
            }
            '*' => {
                tokens.push(Token::Star);
                i += 1;
            }
            '/' => {
                tokens.push(Token::Slash);
                i += 1;
            }
            '%' => {
                tokens.push(Token::Percent);
                i += 1;
            }
            '(' => {
                tokens.push(Token::LParen);
                i += 1;
            }
            ')' => {
                tokens.push(Token::RParen);
                i += 1;
            }
            ',' => {
                tokens.push(Token::Comma);
                i += 1;
            }
            '=' if chars.get(i + 1) == Some(&'=') => {
                tokens.push(Token::EqEq);
                i += 2;
            }
            '!' if chars.get(i + 1) == Some(&'=') => {
                tokens.push(Token::NotEq);
                i += 2;
            }
            '!' => {
                tokens.push(Token::Bang);
                i += 1;
            }
            '<' if chars.get(i + 1) == Some(&'=') => {
                tokens.push(Token::LtEq);
                i += 2;
            }
            '<' => {
                tokens.push(Token::Lt);
                i += 1;
            }
            '>' if chars.get(i + 1) == Some(&'=') => {
                tokens.push(Token::GtEq);
                i += 2;
            }
            '>' => {
                tokens.push(Token::Gt);
                i += 1;
            }
            '&' if chars.get(i + 1) == Some(&'&') => {
                tokens.push(Token::And);
                i += 2;
            }
            '|' if chars.get(i + 1) == Some(&'|') => {
                tokens.push(Token::Or);
                i += 2;
            }
            '"' | '\'' => {
                let quote = c;
                i += 1;
                let mut out = String::new();
                let mut closed = false;
                while i < chars.len() {
                    let ch = chars[i];
                    if ch == '\\' && i + 1 < chars.len() {
                        out.push(chars[i + 1]);
                        i += 2;
                        continue;
                    }
                    if ch == quote {
                        closed = true;
                        i += 1;
                        break;
                    }
                    out.push(ch);
                    i += 1;
                }
                if !closed {
                    return Err("unterminated string literal".into());
                }
                tokens.push(Token::Str(out));
            }
            d if d.is_ascii_digit() => {
                let start = i;
                while i < chars.len() && (chars[i].is_ascii_digit() || chars[i] == '.') {
                    i += 1;
                }
                let raw: String = chars[start..i].iter().collect();
                let n = raw
                    .parse::<f64>()
                    .map_err(|_| format!("invalid number '{raw}'"))?;
                tokens.push(Token::Number(n));
            }
            a if a.is_ascii_alphabetic() || a == '_' => {
                let start = i;
                while i < chars.len()
                    && (chars[i].is_ascii_alphanumeric() || chars[i] == '_' || chars[i] == '.')
                {
                    i += 1;
                }
                let ident: String = chars[start..i].iter().collect();
                match ident.as_str() {
                    "true" => tokens.push(Token::Bool(true)),
                    "false" => tokens.push(Token::Bool(false)),
                    "null" => tokens.push(Token::Null),
                    _ => tokens.push(Token::Ident(ident)),
                }
            }
            other => return Err(format!("unexpected character '{other}'")),
        }
    }
    Ok(tokens)
}

#[derive(Debug, Clone)]
enum Expr {
    Lit(FormulaValue),
    Ident(String),
    Unary { op: UnaryOp, expr: Box<Expr> },
    Binary { op: BinOp, left: Box<Expr>, right: Box<Expr> },
    Call { name: String, args: Vec<Expr> },
}

#[derive(Debug, Clone, Copy)]
enum UnaryOp {
    Neg,
    Not,
}

#[derive(Debug, Clone, Copy)]
enum BinOp {
    Add,
    Sub,
    Mul,
    Div,
    Rem,
    Eq,
    Neq,
    Lt,
    Lte,
    Gt,
    Gte,
    And,
    Or,
}

struct Parser {
    tokens: Vec<Token>,
    pos: usize,
}

impl Parser {
    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.pos)
    }

    fn next(&mut self) -> Option<Token> {
        let tok = self.tokens.get(self.pos).cloned();
        if tok.is_some() {
            self.pos += 1;
        }
        tok
    }

    fn parse_or(&mut self, depth: usize) -> Result<Expr, String> {
        if depth > MAX_DEPTH {
            return Err("formula exceeds maximum nesting depth".into());
        }
        let mut expr = self.parse_and(depth + 1)?;
        while matches!(self.peek(), Some(Token::Or)) {
            self.next();
            let right = self.parse_and(depth + 1)?;
            expr = Expr::Binary {
                op: BinOp::Or,
                left: Box::new(expr),
                right: Box::new(right),
            };
        }
        Ok(expr)
    }

    fn parse_and(&mut self, depth: usize) -> Result<Expr, String> {
        let mut expr = self.parse_eq(depth + 1)?;
        while matches!(self.peek(), Some(Token::And)) {
            self.next();
            let right = self.parse_eq(depth + 1)?;
            expr = Expr::Binary {
                op: BinOp::And,
                left: Box::new(expr),
                right: Box::new(right),
            };
        }
        Ok(expr)
    }

    fn parse_eq(&mut self, depth: usize) -> Result<Expr, String> {
        let mut expr = self.parse_cmp(depth + 1)?;
        while let Some(op) = match self.peek() {
            Some(Token::EqEq) => Some(BinOp::Eq),
            Some(Token::NotEq) => Some(BinOp::Neq),
            _ => None,
        } {
            self.next();
            let right = self.parse_cmp(depth + 1)?;
            expr = Expr::Binary {
                op,
                left: Box::new(expr),
                right: Box::new(right),
            };
        }
        Ok(expr)
    }

    fn parse_cmp(&mut self, depth: usize) -> Result<Expr, String> {
        let mut expr = self.parse_add(depth + 1)?;
        while let Some(op) = match self.peek() {
            Some(Token::Lt) => Some(BinOp::Lt),
            Some(Token::LtEq) => Some(BinOp::Lte),
            Some(Token::Gt) => Some(BinOp::Gt),
            Some(Token::GtEq) => Some(BinOp::Gte),
            _ => None,
        } {
            self.next();
            let right = self.parse_add(depth + 1)?;
            expr = Expr::Binary {
                op,
                left: Box::new(expr),
                right: Box::new(right),
            };
        }
        Ok(expr)
    }

    fn parse_add(&mut self, depth: usize) -> Result<Expr, String> {
        let mut expr = self.parse_mul(depth + 1)?;
        while let Some(op) = match self.peek() {
            Some(Token::Plus) => Some(BinOp::Add),
            Some(Token::Minus) => Some(BinOp::Sub),
            _ => None,
        } {
            self.next();
            let right = self.parse_mul(depth + 1)?;
            expr = Expr::Binary {
                op,
                left: Box::new(expr),
                right: Box::new(right),
            };
        }
        Ok(expr)
    }

    fn parse_mul(&mut self, depth: usize) -> Result<Expr, String> {
        let mut expr = self.parse_unary(depth + 1)?;
        while let Some(op) = match self.peek() {
            Some(Token::Star) => Some(BinOp::Mul),
            Some(Token::Slash) => Some(BinOp::Div),
            Some(Token::Percent) => Some(BinOp::Rem),
            _ => None,
        } {
            self.next();
            let right = self.parse_unary(depth + 1)?;
            expr = Expr::Binary {
                op,
                left: Box::new(expr),
                right: Box::new(right),
            };
        }
        Ok(expr)
    }

    fn parse_unary(&mut self, depth: usize) -> Result<Expr, String> {
        if depth > MAX_DEPTH {
            return Err("formula exceeds maximum nesting depth".into());
        }
        match self.peek() {
            Some(Token::Minus) => {
                self.next();
                Ok(Expr::Unary {
                    op: UnaryOp::Neg,
                    expr: Box::new(self.parse_unary(depth + 1)?),
                })
            }
            Some(Token::Bang) => {
                self.next();
                Ok(Expr::Unary {
                    op: UnaryOp::Not,
                    expr: Box::new(self.parse_unary(depth + 1)?),
                })
            }
            _ => self.parse_primary(depth + 1),
        }
    }

    fn parse_primary(&mut self, depth: usize) -> Result<Expr, String> {
        if depth > MAX_DEPTH {
            return Err("formula exceeds maximum nesting depth".into());
        }
        match self.next() {
            Some(Token::Number(n)) => Ok(Expr::Lit(FormulaValue::Number(n))),
            Some(Token::Str(s)) => Ok(Expr::Lit(FormulaValue::Text(s))),
            Some(Token::Bool(b)) => Ok(Expr::Lit(FormulaValue::Bool(b))),
            Some(Token::Null) => Ok(Expr::Lit(FormulaValue::Null)),
            Some(Token::Ident(name)) => {
                if matches!(self.peek(), Some(Token::LParen)) {
                    self.next();
                    let mut args = Vec::new();
                    if !matches!(self.peek(), Some(Token::RParen)) {
                        loop {
                            args.push(self.parse_or(depth + 1)?);
                            if matches!(self.peek(), Some(Token::Comma)) {
                                self.next();
                            } else {
                                break;
                            }
                        }
                    }
                    if !matches!(self.next(), Some(Token::RParen)) {
                        return Err(format!("expected ')' after arguments to {name}()"));
                    }
                    Ok(Expr::Call { name, args })
                } else {
                    Ok(Expr::Ident(name))
                }
            }
            Some(Token::LParen) => {
                let inner = self.parse_or(depth + 1)?;
                if !matches!(self.next(), Some(Token::RParen)) {
                    return Err("expected ')'".into());
                }
                Ok(inner)
            }
            other => Err(format!("unexpected token {other:?}")),
        }
    }
}

pub fn validate_formula(source: &str) -> Result<(), String> {
    let source = source.trim();
    if source.is_empty() {
        return Err("formula expression must not be empty".into());
    }
    let tokens = tokenize(source)?;
    let mut parser = Parser { tokens, pos: 0 };
    let _ = parser.parse_or(0)?;
    if parser.pos != parser.tokens.len() {
        return Err("unexpected trailing tokens in formula".into());
    }
    Ok(())
}

pub fn evaluate_formula(source: &str, ctx: &FormulaContext) -> Result<FormulaValue, String> {
    let source = source.trim();
    if source.is_empty() {
        return Ok(FormulaValue::Null);
    }
    let tokens = tokenize(source)?;
    let mut parser = Parser { tokens, pos: 0 };
    let expr = parser.parse_or(0)?;
    if parser.pos != parser.tokens.len() {
        return Err("unexpected trailing tokens in formula".into());
    }
    eval_expr(&expr, ctx)
}

fn eval_expr(expr: &Expr, ctx: &FormulaContext) -> Result<FormulaValue, String> {
    match expr {
        Expr::Lit(v) => Ok(v.clone()),
        Expr::Ident(name) => {
            if let Some(val) = ctx.props.get(name) {
                Ok(val.clone())
            } else if let Some(val) = ctx.rollups.get(name) {
                Ok(val.clone())
            } else {
                Ok(FormulaValue::Null)
            }
        }
        Expr::Unary { op, expr } => {
            let v = eval_expr(expr, ctx)?;
            match op {
                UnaryOp::Not => Ok(FormulaValue::Bool(!v.is_truthy())),
                UnaryOp::Neg => {
                    let n = v.as_number().ok_or("unary '-' requires a number")?;
                    Ok(FormulaValue::Number(-n))
                }
            }
        }
        Expr::Binary { op, left, right } => {
            if matches!(op, BinOp::And) {
                let l = eval_expr(left, ctx)?;
                return if !l.is_truthy() {
                    Ok(FormulaValue::Bool(false))
                } else {
                    Ok(FormulaValue::Bool(eval_expr(right, ctx)?.is_truthy()))
                };
            }
            if matches!(op, BinOp::Or) {
                let l = eval_expr(left, ctx)?;
                return if l.is_truthy() {
                    Ok(FormulaValue::Bool(true))
                } else {
                    Ok(FormulaValue::Bool(eval_expr(right, ctx)?.is_truthy()))
                };
            }
            let l = eval_expr(left, ctx)?;
            let r = eval_expr(right, ctx)?;
            match op {
                BinOp::Add => match (&l, &r) {
                    (FormulaValue::Text(_), _) | (_, FormulaValue::Text(_)) => {
                        Ok(FormulaValue::Text(format!("{}{}", l.as_text(), r.as_text())))
                    }
                    _ => Ok(FormulaValue::Number(
                        l.as_number().unwrap_or(0.0) + r.as_number().unwrap_or(0.0),
                    )),
                },
                BinOp::Sub => Ok(FormulaValue::Number(
                    l.as_number().unwrap_or(0.0) - r.as_number().unwrap_or(0.0),
                )),
                BinOp::Mul => Ok(FormulaValue::Number(
                    l.as_number().unwrap_or(0.0) * r.as_number().unwrap_or(0.0),
                )),
                BinOp::Div => {
                    let denom = r.as_number().unwrap_or(0.0);
                    if denom == 0.0 {
                        return Err("division by zero".into());
                    }
                    Ok(FormulaValue::Number(l.as_number().unwrap_or(0.0) / denom))
                }
                BinOp::Rem => {
                    let denom = r.as_number().unwrap_or(0.0);
                    if denom == 0.0 {
                        return Err("modulo by zero".into());
                    }
                    Ok(FormulaValue::Number(l.as_number().unwrap_or(0.0) % denom))
                }
                BinOp::Eq => Ok(FormulaValue::Bool(values_equal(&l, &r))),
                BinOp::Neq => Ok(FormulaValue::Bool(!values_equal(&l, &r))),
                BinOp::Lt => Ok(FormulaValue::Bool(compare_values(&l, &r) < 0)),
                BinOp::Lte => Ok(FormulaValue::Bool(compare_values(&l, &r) <= 0)),
                BinOp::Gt => Ok(FormulaValue::Bool(compare_values(&l, &r) > 0)),
                BinOp::Gte => Ok(FormulaValue::Bool(compare_values(&l, &r) >= 0)),
                BinOp::And | BinOp::Or => unreachable!(),
            }
        }
        Expr::Call { name, args } => eval_call(name, args, ctx),
    }
}

fn values_equal(l: &FormulaValue, r: &FormulaValue) -> bool {
    match (l, r) {
        (FormulaValue::Null, FormulaValue::Null) => true,
        (FormulaValue::Number(a), FormulaValue::Number(b)) => (a - b).abs() < f64::EPSILON,
        (FormulaValue::Bool(a), FormulaValue::Bool(b)) => a == b,
        (FormulaValue::Text(a), FormulaValue::Text(b)) => a == b,
        _ => l.as_text() == r.as_text(),
    }
}

fn compare_values(l: &FormulaValue, r: &FormulaValue) -> i8 {
    if let (Some(a), Some(b)) = (l.as_number(), r.as_number()) {
        if a < b {
            -1
        } else if a > b {
            1
        } else {
            0
        }
    } else {
        match l.as_text().cmp(&r.as_text()) {
            std::cmp::Ordering::Less => -1,
            std::cmp::Ordering::Equal => 0,
            std::cmp::Ordering::Greater => 1,
        }
    }
}

fn eval_call(name: &str, args: &[Expr], ctx: &FormulaContext) -> Result<FormulaValue, String> {
    match name {
        "if" => {
            if args.len() != 3 {
                return Err("if(cond, then, else) expects 3 arguments".into());
            }
            if eval_expr(&args[0], ctx)?.is_truthy() {
                eval_expr(&args[1], ctx)
            } else {
                eval_expr(&args[2], ctx)
            }
        }
        "prop" => {
            if args.len() != 1 {
                return Err("prop(key) expects 1 argument".into());
            }
            let key = eval_expr(&args[0], ctx)?.as_text();
            Ok(ctx.props.get(&key).cloned().unwrap_or(FormulaValue::Null))
        }
        "rollup" => {
            if args.len() != 1 {
                return Err("rollup(key) expects 1 argument".into());
            }
            let key = eval_expr(&args[0], ctx)?.as_text();
            Ok(ctx.rollups.get(&key).cloned().unwrap_or(FormulaValue::Null))
        }
        "empty" => {
            if args.len() != 1 {
                return Err("empty(x) expects 1 argument".into());
            }
            let v = eval_expr(&args[0], ctx)?;
            let is_empty = match v {
                FormulaValue::Null => true,
                FormulaValue::Text(s) => s.trim().is_empty(),
                _ => false,
            };
            Ok(FormulaValue::Bool(is_empty))
        }
        "coalesce" => {
            for arg in args {
                let v = eval_expr(arg, ctx)?;
                if !matches!(v, FormulaValue::Null) && v.as_text() != "" {
                    return Ok(v);
                }
            }
            Ok(FormulaValue::Null)
        }
        "concat" => {
            let mut out = String::new();
            for arg in args {
                out.push_str(&eval_expr(arg, ctx)?.as_text());
            }
            Ok(FormulaValue::Text(out))
        }
        "len" => {
            if args.len() != 1 {
                return Err("len(x) expects 1 argument".into());
            }
            Ok(FormulaValue::Number(
                eval_expr(&args[0], ctx)?.as_text().chars().count() as f64,
            ))
        }
        "lower" => {
            if args.len() != 1 {
                return Err("lower(x) expects 1 argument".into());
            }
            Ok(FormulaValue::Text(
                eval_expr(&args[0], ctx)?.as_text().to_lowercase(),
            ))
        }
        "upper" => {
            if args.len() != 1 {
                return Err("upper(x) expects 1 argument".into());
            }
            Ok(FormulaValue::Text(
                eval_expr(&args[0], ctx)?.as_text().to_uppercase(),
            ))
        }
        "contains" => {
            if args.len() != 2 {
                return Err("contains(haystack, needle) expects 2 arguments".into());
            }
            let h = eval_expr(&args[0], ctx)?.as_text();
            let n = eval_expr(&args[1], ctx)?.as_text();
            Ok(FormulaValue::Bool(h.contains(&n)))
        }
        "round" => {
            if args.is_empty() || args.len() > 2 {
                return Err("round(n, digits?) expects 1 or 2 arguments".into());
            }
            let n = eval_expr(&args[0], ctx)?
                .as_number()
                .ok_or("round requires a number")?;
            let digits = if args.len() == 2 {
                eval_expr(&args[1], ctx)?.as_number().unwrap_or(0.0).clamp(0.0, 10.0) as i32
            } else {
                0
            };
            let factor = 10f64.powi(digits);
            Ok(FormulaValue::Number((n * factor).round() / factor))
        }
        "floor" => {
            if args.len() != 1 {
                return Err("floor(n) expects 1 argument".into());
            }
            let n = eval_expr(&args[0], ctx)?
                .as_number()
                .ok_or("floor requires a number")?;
            Ok(FormulaValue::Number(n.floor()))
        }
        "ceil" => {
            if args.len() != 1 {
                return Err("ceil(n) expects 1 argument".into());
            }
            let n = eval_expr(&args[0], ctx)?
                .as_number()
                .ok_or("ceil requires a number")?;
            Ok(FormulaValue::Number(n.ceil()))
        }
        "abs" => {
            if args.len() != 1 {
                return Err("abs(n) expects 1 argument".into());
            }
            let n = eval_expr(&args[0], ctx)?
                .as_number()
                .ok_or("abs requires a number")?;
            Ok(FormulaValue::Number(n.abs()))
        }
        "min" | "max" => {
            if args.is_empty() {
                return Err(format!("{name}(...) requires at least 1 argument"));
            }
            let mut best: Option<f64> = None;
            for arg in args {
                if let Some(n) = eval_expr(arg, ctx)?.as_number() {
                    best = Some(match best {
                        None => n,
                        Some(b) => {
                            if name == "min" {
                                b.min(n)
                            } else {
                                b.max(n)
                            }
                        }
                    });
                }
            }
            Ok(best.map_or(FormulaValue::Null, FormulaValue::Number))
        }
        "now" => Ok(FormulaValue::Number(ctx.now_ms as f64)),
        "formatPercent" => {
            if args.len() != 1 {
                return Err("formatPercent(n) expects 1 argument".into());
            }
            let n = eval_expr(&args[0], ctx)?.as_number().unwrap_or(0.0);
            Ok(FormulaValue::Text(format!("{}%", n.round() as i64)))
        }
        other => Err(format!("unknown formula function '{other}'")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evaluates_arithmetic_and_precedence() {
        let ctx = FormulaContext::default();
        assert_eq!(
            evaluate_formula("2 + 3 * 4", &ctx).unwrap(),
            FormulaValue::Number(14.0)
        );
        assert_eq!(
            evaluate_formula("(2 + 3) * 4", &ctx).unwrap(),
            FormulaValue::Number(20.0)
        );
        assert_eq!(
            evaluate_formula("round(10 / 3, 2)", &ctx).unwrap(),
            FormulaValue::Number(3.33)
        );
    }

    #[test]
    fn evaluates_properties_rollups_and_conditionals() {
        let mut ctx = FormulaContext::default();
        ctx.props
            .insert("budget".into(), FormulaValue::Number(1200.0));
        ctx.props
            .insert("spent".into(), FormulaValue::Number(300.0));
        ctx.rollups
            .insert("task_progress".into(), FormulaValue::Number(75.0));

        assert_eq!(
            evaluate_formula("prop(\"budget\") - prop(\"spent\")", &ctx).unwrap(),
            FormulaValue::Number(900.0)
        );
        assert_eq!(
            evaluate_formula(
                "if(rollup(\"task_progress\") >= 100, \"Done\", formatPercent(rollup(\"task_progress\")))",
                &ctx
            )
            .unwrap(),
            FormulaValue::Text("75%".into())
        );
    }

    #[test]
    fn rejects_invalid_and_unsafe_expressions() {
        let ctx = FormulaContext::default();
        assert!(evaluate_formula("1 / 0", &ctx).is_err());
        assert!(evaluate_formula("eval(\"1+1\")", &ctx).is_err());
        assert!(validate_formula("if(true, 1)").is_ok()); // syntax ok, arity fails on eval
        assert!(evaluate_formula("if(true, 1)", &ctx).is_err());
        assert!(validate_formula("1 + (2").is_err());
    }
}
