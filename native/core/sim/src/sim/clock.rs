//! The clock of the work leases and timings. `std::time::Instant` panics on
//! `wasm32-unknown-unknown`, so there the web page gives the time.

#[cfg(not(target_arch = "wasm32"))]
pub use std::time::Instant;

#[cfg(target_arch = "wasm32")]
pub use web::{Instant, set_now_usec};

#[cfg(target_arch = "wasm32")]
mod web {
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::Duration;

    static NOW_USEC: AtomicU64 = AtomicU64::new(0);

    /// Set the time. The web bridge calls this before each step of the game.
    pub fn set_now_usec(value: u64) {
        NOW_USEC.store(value, Ordering::Relaxed);
    }

    /// The part of `std::time::Instant` that the simulation uses.
    #[derive(Clone, Copy)]
    pub struct Instant(u64);

    impl Instant {
        pub fn now() -> Self {
            Self(NOW_USEC.load(Ordering::Relaxed))
        }

        pub fn elapsed(&self) -> Duration {
            Duration::from_micros(Self::now().0.saturating_sub(self.0))
        }
    }
}
