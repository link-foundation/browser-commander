//! Fingerprint parity between a real Chrome and a controlled one.
//!
//! The modules here are pure data and pure functions: a profile describes the
//! environment a page is allowed to see, the presets are ready-made machines,
//! and automation parity removes the launch-time differences a controlled
//! browser would otherwise show. Nothing here opens a browser, so all of it is
//! unit tested without one. See `docs/case-studies/issue-79` for the
//! measurements these modules are built on.

pub mod apply;
pub mod automation_parity;
pub mod cdp_overrides;
pub mod derive;
pub mod field_mechanisms;
pub mod init_script;
pub mod limitations;
pub mod presets;
pub mod profile;

pub use apply::{AppliedFingerprint, ApplyOptions, CdpTransport, apply_fingerprint};
pub use automation_parity::{
    AUTOMATION_CONTROLLED_OFF_ARG, AUTOMATION_CONTROLLED_TRIGGERS, AutomationTrigger,
    DetectedTrigger, PLAYWRIGHT_HEADLESS_POINTER_ARG, PLAYWRIGHT_SOFTWARE_WEBGL_ARG,
    apply_automation_parity_args, detect_automation_controlled_triggers,
    disables_automation_controlled, parity_ignored_default_args,
};
pub use cdp_overrides::{CdpCommand, build_cdp_emulation_commands};
pub use derive::derive_user_agent_data;
pub use field_mechanisms::{
    FINGERPRINT_FIELD_MECHANISMS, FieldMechanism, fingerprint_field_mechanism,
};
pub use init_script::{
    FINGERPRINT_PAYLOAD_SOURCE, InitScriptOptions, build_fingerprint_init_script,
    build_init_script_config,
};
pub use limitations::{
    FINGERPRINT_LIMITATIONS, FINGERPRINT_LIMITATIONS_SOURCE, FingerprintLimitation,
    LimitationContext, LimitationEvidence, LimitationSeverity, find_fingerprint_limitation,
    relevant_fingerprint_limitations,
};
pub use presets::{
    DEFAULT_CHROME_VERSION, FINGERPRINT_PRESET_NAMES, create_default_fingerprint_preset,
    create_fingerprint_preset,
};
pub use profile::{
    BrandVersion, ColorScheme, FingerprintProfile, ForcedColors, GeolocationProfile, ReducedMotion,
    ScreenProfile, UserAgentData, ViewportProfile, WebglProfile, resolve_fingerprint_profile,
};
