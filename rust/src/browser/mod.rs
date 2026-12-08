//! Browser management for browser automation.
//!
//! This module provides utilities for:
//! - Launching browser instances
//! - Navigation operations

mod browser_cookie_cache;
mod browser_cookie_credentials;
mod browser_cookie_crypto;
pub mod browser_cookie_session;
mod browser_cookie_sources;
mod browser_cookies;
pub use browser_cookie_session::{
    SessionSource, SessionValidator, SiteSession, find_site_sessions, read_browser_cookie_session,
};
pub mod browser_process;
mod browser_profile_files;
mod browser_profiles;
mod browser_sources;
pub mod cdp_endpoint;
mod cdp_trace_events;
pub mod chrome_for_testing;
pub mod chromiumoxide_adapter;
mod chromiumoxide_network;
mod chromiumoxide_trace;
pub mod connector;
pub mod persistent_profile;
pub mod persistent_session;
pub use persistent_session::{PersistentOptions, PersistentSession, connect_or_launch};
pub mod debugging_port;
mod default_browser;
mod engine_launch;
pub mod extension_relay;
pub mod launch_diagnostics;
mod launch_executable;
pub mod launcher;
pub mod media;
pub mod migration;
pub mod navigation_ops;
pub mod node_bridge;
pub mod open_in_user_browser;
pub mod parity;
pub mod playwright_driver_page;
pub mod profile_directory;
pub mod raw_cdp;
pub mod real_browser;
pub mod restrictions;
pub mod safari;
mod safari_cookies;
mod safari_profiles;
pub mod session_cookies;
mod session_persistence;
pub mod snapshot;
pub mod storage_state;
pub use session_cookies::{clear_cookies, set_cookies};
pub mod system_browser;
pub mod webdriver;

pub use browser_cookie_cache::clear_browser_cookie_memory_cache;
pub use browser_cookie_sources::{
    CookieSourceListing, ImportSource, list_cookie_sources, resolve_import_source,
};
pub use browser_cookies::{BrowserCookie, BrowserCookieReadOptions, read_browser_cookies};
pub use browser_process::BrowserProcess;
pub use browser_profiles::{
    BrowserProfile, BrowserProfileOptions, SUPPORTED_COOKIE_BROWSERS, is_default_browser_keyword,
    list_browser_profiles, resolve_source_browser,
};
pub use browser_sources::{
    BrowserSource, Environment, SafeStorageIdentity, browser_family, browser_ids, browser_sources,
    default_browser_identifiers, find_browser_source, is_single_profile_browser,
    normalize_browser_id, resolve_browser_roots, safe_storage_identity,
};
pub use cdp_endpoint::{
    CdpEndpointRequest, fetch_cdp_version, read_dev_tools_active_port, wait_for_cdp_endpoint,
};
pub use chrome_for_testing::{
    CHROME_FOR_TESTING_PRESET, chrome_for_testing_restrictions, default_restrictions_for,
    is_chrome_for_testing,
};
pub use chromiumoxide_adapter::ChromiumoxidePage;
pub use connector::{ConnectOptions, connect_browser};
pub use debugging_port::{PortRaceError, assert_fixed_debugging_port, reserve_loopback_port};
pub use default_browser::{
    RunCommand, browser_for_identifier, default_run_command, parse_mac_launch_services_handler,
    parse_windows_prog_id, resolve_default_browser,
};
pub use launcher::{
    Browser, LAUNCH_MODES, LaunchMode, LaunchOptions, LaunchResult, launch_browser,
};
pub use media::{ColorScheme, EmulateMediaOptions, emulate_media};
pub use navigation_ops::{
    NavigationOptions, NavigationResult, NavigationVerificationResult, WaitUntil, goto,
    verify_navigation, wait_for_navigation, wait_for_url_stabilization,
};
pub use node_bridge::NodeBridgePage;
pub use open_in_user_browser::{
    OpenInUserBrowserResult, build_open_command, open_in_user_browser, validate_open_url,
};
pub use persistent_profile::{
    CONTINUE_SESSION_FEATURE, FIREFOX_KEEP_SESSION_COOKIES_PREFERENCES,
    KEEP_SESSION_COOKIES_SWITCH, SESSION_RESTORE_FILES, SessionCookieWarning, clear_restored_tabs,
    persistent_profile_args, prepare_session_restore, resolve_keep_session_cookies,
};
pub use playwright_driver_page::{PlaywrightConnect, PlaywrightDriverPage, PlaywrightLaunch};
pub use profile_directory::{
    create_temporary_user_data_dir, prepare_user_data_dir, remove_user_data_dir,
};
pub use raw_cdp::RawCdpCommand;
pub use real_browser::{
    DEFAULT_CLOSE_TIMEOUT, DEFAULT_PORT_ATTEMPTS, RealBrowserLaunchResult, RealBrowserOptions,
    build_real_browser_args, launch_and_connect_real_browser, launch_real_browser,
    resolve_system_browser_executable,
};
pub use restrictions::{
    LAUNCH_RESTRICTIONS_SOURCE, LaunchRestriction, ResolvedRestrictions, launch_restriction_preset,
    launch_restriction_presets, launch_restrictions, merge_feature_switches, resolve_restrictions,
};
pub use snapshot::{
    SnapshotLaunchResult, SnapshotOptions, SnapshotReport, launch_snapshot, snapshot_user_data_dir,
};
pub use storage_state::{
    StorageEntry, StorageOrigin, StorageState, StorageStateInput, save_storage_state,
};
pub use system_browser::{
    assert_dedicated_user_data_dir, default_real_browser_user_data_dir,
    known_default_user_data_dirs, resolve_browser_executable,
};
