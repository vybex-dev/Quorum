// The C-style interface the browser calls once this crate is built for wasm32-unknown-unknown. There is one world per
// WebAssembly instance. Numbers go in through `q_alloc`ed buffers; state comes out as pointers into linear memory, which
// JavaScript wraps in typed-array views without copying. Pointers stay valid until the next call that changes the world
// (`q_tick`, an input, `q_create`) or grows memory, so a caller takes fresh views after each batch of ticks.
use crate::world::{Params, World, LAWS};
use std::cell::RefCell;

thread_local! {
    static WORLD: RefCell<Option<World>> = const { RefCell::new(None) };
}

fn with<R>(default: R, f: impl FnOnce(&mut World) -> R) -> R {
    WORLD.with(|w| w.borrow_mut().as_mut().map_or(default, f))
}

#[no_mangle]
pub extern "C" fn q_alloc(len: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(len.max(1));
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

/// # Safety
/// `ptr` and `len` must be a pair returned by `q_alloc` and not freed before.
#[no_mangle]
pub unsafe extern "C" fn q_free(ptr: *mut u8, len: usize) {
    drop(Vec::from_raw_parts(ptr, 0, len.max(1)));
}

/// Builds a world. Returns 0 on success, -1 when the parameters or seed are not valid.
/// # Safety
/// The two pointers must address `params_len` f64 values and `seed_len` bytes of UTF-8.
#[no_mangle]
pub unsafe extern "C" fn q_create(params: *const f64, params_len: usize, seed: *const u8, seed_len: usize) -> i32 {
    let flat = std::slice::from_raw_parts(params, params_len);
    let Ok(seed) = std::str::from_utf8(std::slice::from_raw_parts(seed, seed_len)) else { return -1 };
    let Some(p) = Params::from_slice(flat) else { return -1 };
    WORLD.with(|w| *w.borrow_mut() = Some(World::new(p, seed)));
    0
}

#[no_mangle] pub extern "C" fn q_tick(count: u32) { with((), |w| for _ in 0..count { w.tick() }) }
#[no_mangle] pub extern "C" fn q_state_hash() -> u32 { with(0, |w| w.state_hash()) }
#[no_mangle] pub extern "C" fn q_discrete_hash() -> u32 { with(0, |w| w.discrete_hash()) }
#[no_mangle] pub extern "C" fn q_tick_count() -> u32 { with(0, |w| w.tick) }
#[no_mangle] pub extern "C" fn q_step_count() -> u32 { with(0, |w| w.step) }
#[no_mangle] pub extern "C" fn q_agent_count() -> u32 { with(0, |w| w.n() as u32) }
#[no_mangle] pub extern "C" fn q_flips() -> f64 { with(0.0, |w| w.flips as f64) }
#[no_mangle] pub extern "C" fn q_rift_length() -> f64 { with(0.0, |w| w.rift_length()) }
#[no_mangle] pub extern "C" fn q_whisper_ready_at() -> u32 { with(0, |w| w.whisper_ready_at) }
/// The x of the last cut, or -1 when the network is whole.
#[no_mangle] pub extern "C" fn q_cut_x() -> f64 { with(-1.0, |w| w.cut_x.unwrap_or(-1.0)) }

// ---- player input -------------------------------------------------------------------------------------------------
#[no_mangle] pub extern "C" fn q_kick() { with((), |w| w.kick()) }
#[no_mangle] pub extern "C" fn q_cut(x: f64) { with((), |w| w.cut(x)) }
#[no_mangle] pub extern "C" fn q_heal() { with((), |w| w.heal()) }
/// 0 invalid, 1 cooldown, 2 heard and resisted, 3 adopted.
#[no_mangle] pub extern "C" fn q_whisper(agent: u32, law: u32, level: u32) -> u32 { with(0, |w| w.whisper(agent as usize, law as usize, level as usize) as u32) }

// ---- state, as pointers into linear memory --------------------------------------------------------------------------
#[no_mangle] pub extern "C" fn q_x_ptr() -> *const f64 { with(std::ptr::null(), |w| w.x.as_ptr()) }
#[no_mangle] pub extern "C" fn q_y_ptr() -> *const f64 { with(std::ptr::null(), |w| w.y.as_ptr()) }
#[no_mangle] pub extern "C" fn q_belief_ptr(law: u32) -> *const u8 { with(std::ptr::null(), |w| w.belief.get(law as usize).map_or(std::ptr::null(), |a| a.as_ptr())) }
#[no_mangle] pub extern "C" fn q_committed_ptr(law: u32) -> *const u8 { with(std::ptr::null(), |w| w.committed.get(law as usize).map_or(std::ptr::null(), |a| a.as_ptr())) }
#[no_mangle] pub extern "C" fn q_stable_ptr(law: u32) -> *const u8 { with(std::ptr::null(), |w| w.stable.get(law as usize).map_or(std::ptr::null(), |a| a.as_ptr())) }
#[no_mangle] pub extern "C" fn q_persuadability_ptr() -> *const f64 { with(std::ptr::null(), |w| w.persuadability.as_ptr()) }
#[no_mangle] pub extern "C" fn q_zealot_ptr() -> *const u8 { with(std::ptr::null(), |w| w.zealot.as_ptr()) }
#[no_mangle] pub extern "C" fn q_observer_ptr() -> *const u8 { with(std::ptr::null(), |w| w.observer.as_ptr()) }
/// Objects are 7 f64 each: x, y, vx, vy, r, m, fog (the variance of the position, 0 for a normal object).
#[no_mangle] pub extern "C" fn q_objects_ptr() -> *const f64 { with(std::ptr::null(), |w| w.objects.as_ptr() as *const f64) }
#[no_mangle] pub extern "C" fn q_object_count() -> u32 { with(0, |w| w.objects.len() as u32) }
#[no_mangle] pub extern "C" fn q_field_cols() -> u32 { with(0, |w| w.field.cols as u32) }
#[no_mangle] pub extern "C" fn q_field_rows() -> u32 { with(0, |w| w.field.rows as u32) }
#[no_mangle] pub extern "C" fn q_owner_ptr() -> *const u32 { with(std::ptr::null(), |w| w.field.owner.as_ptr()) }
#[no_mangle] pub extern "C" fn q_observed_ptr() -> *const u8 { with(std::ptr::null(), |w| w.field.observed.as_ptr()) }
// Graph in CSR form: the neighbours of agent i are to[off[i]..off[i + 1]]; up[e] is 0 for a link that is cut.
#[no_mangle] pub extern "C" fn q_graph_off_ptr() -> *const u32 { with(std::ptr::null(), |w| w.off.as_ptr()) }
#[no_mangle] pub extern "C" fn q_graph_to_ptr() -> *const u32 { with(std::ptr::null(), |w| w.to.as_ptr()) }
#[no_mangle] pub extern "C" fn q_graph_up_ptr() -> *const u8 { with(std::ptr::null(), |w| w.up.as_ptr()) }
#[no_mangle] pub extern "C" fn q_graph_delay_ptr() -> *const u8 { with(std::ptr::null(), |w| w.delay.as_ptr()) }
#[no_mangle] pub extern "C" fn q_graph_len() -> u32 { with(0, |w| w.to.len() as u32) }
#[no_mangle] pub extern "C" fn q_group_ptr() -> *const i32 { with(std::ptr::null(), |w| w.group.as_ptr()) }
#[no_mangle] pub extern "C" fn q_group_count() -> u32 { with(0, |w| w.group_sizes.len() as u32) }
#[no_mangle] pub extern "C" fn q_largest_group() -> u32 { with(0, |w| w.group_sizes.iter().copied().max().unwrap_or(0)) }

/// Statistics of one law's committed values, written as five f64 to `out`: mean, most common value, its share, number of
/// distinct values, entropy in bits (src/sim/metrics.js lawStats).
/// # Safety
/// `out` must address five f64.
#[no_mangle]
pub unsafe extern "C" fn q_law_stats(law: u32, out: *mut f64) {
    with((), |w| {
        if law as usize >= LAWS {
            return;
        }
        let values = &w.committed[law as usize];
        let mut counts = [0usize; 32];
        let mut sum = 0usize;
        for &v in values {
            counts[v as usize] += 1;
            sum += v as usize;
        }
        let n = values.len() as f64;
        let (mut top, mut share, mut entropy, mut distinct) = (0usize, 0.0f64, 0.0f64, 0usize);
        for (v, &c) in counts.iter().enumerate() {
            if c == 0 {
                continue;
            }
            distinct += 1;
            let p = c as f64 / n;
            entropy -= p * p.log2();
            if p > share {
                share = p;
                top = v;
            }
        }
        let o = std::slice::from_raw_parts_mut(out, 5);
        o.copy_from_slice(&[sum as f64 / n, top as f64, share, distinct as f64, entropy]);
    })
}
