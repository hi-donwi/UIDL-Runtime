use std::fmt;

/// The error codes of the specification (`spec/semantics/errors.md`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[non_exhaustive]
pub enum ErrorCode {
    /// The major version of the document is not the one this runtime reads.
    UnsupportedVersion,
    /// The version of the document is not `major.minor`.
    MalformedVersion,
    /// The document does not have the shape of a UIDL document.
    DocumentValidation,
    /// A part of the document, such as an action, does not have the shape of its kind.
    Validation,
    /// A node names a component the runtime does not hold.
    UnsupportedComponent,
    /// An action names a state path a document may not write.
    InvalidState,
    /// An action is of no kind the specification knows.
    UnknownAction,
    /// The document cannot be rendered within the limits of the runtime.
    Render,
}

impl ErrorCode {
    /// The code as the specification writes it.
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::UnsupportedVersion => "UNSUPPORTED_VERSION",
            Self::MalformedVersion => "MALFORMED_VERSION",
            Self::DocumentValidation => "DOCUMENT_VALIDATION",
            Self::Validation => "VALIDATION",
            Self::UnsupportedComponent => "UNSUPPORTED_COMPONENT",
            Self::InvalidState => "INVALID_STATE",
            Self::UnknownAction => "UNKNOWN_ACTION",
            Self::Render => "RENDER",
        }
    }
}

impl fmt::Display for ErrorCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// A failure with the stable code of the specification and a sentence for a person.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Error {
    /// What went wrong, for a program.
    pub code: ErrorCode,
    /// What went wrong, for a person.
    pub message: String,
}

impl Error {
    pub(crate) fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for Error {}
