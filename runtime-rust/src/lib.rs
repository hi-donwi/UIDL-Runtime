#![doc = include_str!("../README.md")]

mod action;
mod check;
mod document;
mod error;
mod expr;
mod json;
mod params;
mod render;
mod runtime;
mod scope;
mod state;
mod theme;

pub use action::{
    validate_action, ApiRequest, CommandRequest, DownloadRequest, Method, MutationRequest,
    Operation, QueryRequest, Request, RequestKind,
};
pub use check::Problem;
pub use document::{check_version, validate_document, Document, MAX_NODE_DEPTH, SPEC_VERSION};
pub use error::{Error, ErrorCode};
pub use expr::{evaluate, is_met, MAX_EXPR_DEPTH};
pub use render::{RenderFailure, Rendered, RenderedNode, DEFAULT_MAX_NODES, WIDGET_TYPES};
pub use runtime::{Effect, Host, HostError, Pending, Report, Response, Runtime};
pub use scope::{get_by_path, reserved_segment, Scope};
pub use state::State;
pub use theme::{token_ref_to_css_var, Theme};
