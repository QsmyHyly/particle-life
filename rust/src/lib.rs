#![allow(static_mut_refs)]

// 粒子生命 20 的物理核心。
// 力表、粒子位置和速度都放在线性内存里，JS 通过导出的指针读取和写入；
// 每帧只需要一次 pl_step 调用，粒子对的计算全在 Rust/WASM 里完成。

const TYPES: usize = 20;
const MAXN: usize = 4096;
const MAX_CELLS: usize = 2048;
const CELL_LIMIT: usize = 45;

static mut N: usize = 0;
static mut W: f32 = 360.0;
static mut H: f32 = 320.0;

static mut X: [f32; MAXN] = [0.0; MAXN];
static mut Y: [f32; MAXN] = [0.0; MAXN];
static mut VX: [f32; MAXN] = [0.0; MAXN];
static mut VY: [f32; MAXN] = [0.0; MAXN];
static mut TY: [u8; MAXN] = [0; MAXN];
static mut AX: [f32; MAXN] = [0.0; MAXN];
static mut AY: [f32; MAXN] = [0.0; MAXN];
static mut HEAD: [i32; MAX_CELLS] = [-1; MAX_CELLS];
static mut NEXT: [i32; MAXN] = [-1; MAXN];

// 力表：T[src * 20 + dst] = 行 src 对列 dst 的力；正数把 dst 吸向 src
static mut TF: [f32; TYPES * TYPES] = [0.0; TYPES * TYPES];

static mut R_MAX: f32 = 66.0;
static mut K_FORCE: f32 = 300.0;
static mut CORE: f32 = 12.0;
static mut CORE_K: f32 = 900.0;
static mut DRAG: f32 = 0.7;
static mut VMAX: f32 = 230.0;
static mut BOUNDARY: u32 = 0; // 0 环绕，1 反弹

#[inline]
fn rng_next(s: &mut u32) -> u32 {
    let mut x = *s;
    if x == 0 {
        x = 0x9e37_79b9;
    }
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    *s = x;
    x
}

#[inline]
fn rf(s: &mut u32) -> f32 {
    (rng_next(s) >> 8) as f32 * (1.0 / 16_777_216.0)
}

#[inline]
fn rand_seed(seed: u32) -> u32 {
    seed.wrapping_mul(2_654_435_761).wrapping_add(0x9e37_79b9)
}

#[no_mangle]
pub extern "C" fn pl_capacity() -> u32 {
    MAXN as u32
}

#[no_mangle]
pub extern "C" fn pl_get_count() -> u32 {
    unsafe { N as u32 }
}

#[no_mangle]
pub extern "C" fn pl_x_ptr() -> *const f32 {
    unsafe { X.as_ptr() }
}

#[no_mangle]
pub extern "C" fn pl_y_ptr() -> *const f32 {
    unsafe { Y.as_ptr() }
}

#[no_mangle]
pub extern "C" fn pl_vx_ptr() -> *const f32 {
    unsafe { VX.as_ptr() }
}

#[no_mangle]
pub extern "C" fn pl_vy_ptr() -> *const f32 {
    unsafe { VY.as_ptr() }
}

#[no_mangle]
pub extern "C" fn pl_types_ptr() -> *const u8 {
    unsafe { TY.as_ptr() }
}

#[no_mangle]
pub extern "C" fn pl_table_ptr() -> *mut f32 {
    unsafe { TF.as_mut_ptr() }
}

#[no_mangle]
pub extern "C" fn pl_set_bounds(w: f32, h: f32) {
    unsafe {
        W = if w > 1.0 { w } else { 1.0 };
        H = if h > 1.0 { h } else { 1.0 };
    }
}

fn init_particle(i: usize, s: &mut u32) {
    unsafe {
        X[i] = rf(s) * W;
        Y[i] = rf(s) * H;
        VX[i] = (rf(s) - 0.5) * 40.0;
        VY[i] = (rf(s) - 0.5) * 40.0;
        TY[i] = (i % TYPES) as u8;
    }
}

/// 调整粒子数量；新增的粒子随机落点，已有粒子的位置不动。
#[no_mangle]
pub extern "C" fn pl_set_count(n: u32, seed: u32) {
    unsafe {
        let new_n = if n as usize > MAXN { MAXN } else { n as usize };
        let old_n = N;
        if new_n > old_n {
            let mut s = rand_seed(seed);
            for i in old_n..new_n {
                init_particle(i, &mut s);
            }
        }
        N = new_n;
    }
}

/// 只重撒粒子（位置、速度），力表不动。
#[no_mangle]
pub extern "C" fn pl_randomize_positions(seed: u32) {
    unsafe {
        let mut s = rand_seed(seed);
        for i in 0..N {
            init_particle(i, &mut s);
        }
    }
}

/// 只重随机力表，粒子不动。
#[no_mangle]
pub extern "C" fn pl_randomize_table(seed: u32) {
    unsafe {
        let mut s = rand_seed(seed);
        for i in 0..TYPES {
            for j in 0..TYPES {
                let v = if i == j {
                    0.5
                } else {
                    let u = rf(&mut s);
                    if u < 0.4 {
                        0.0
                    } else {
                        match (rf(&mut s) * 4.0) as u32 & 3 {
                            0 => -1.0,
                            1 => -0.5,
                            2 => 0.5,
                            _ => 1.0,
                        }
                    }
                };
                TF[i * TYPES + j] = v;
            }
        }
    }
}

/// 只换力表模板，粒子不动。0 追逃、1 配对、2 成团、3 分家。
#[no_mangle]
pub extern "C" fn pl_set_template(id: u32) {
    unsafe {
        for i in 0..TYPES {
            for j in 0..TYPES {
                let v = match id {
                    0 => {
                        if i == j {
                            0.5
                        } else if j == (i + 1) % TYPES {
                            -1.0
                        } else if i == (j + 1) % TYPES {
                            1.0
                        } else {
                            0.0
                        }
                    }
                    1 => {
                        if i == j {
                            0.5
                        } else if (i >> 1) == (j >> 1) {
                            1.0
                        } else {
                            0.0
                        }
                    }
                    2 => {
                        if i == j {
                            1.0
                        } else {
                            0.5
                        }
                    }
                    _ => {
                        if i == j {
                            1.0
                        } else if (i / 5) == (j / 5) {
                            0.5
                        } else {
                            -1.0
                        }
                    }
                };
                TF[i * TYPES + j] = v;
            }
        }
    }
}

#[no_mangle]
pub extern "C" fn pl_set_params(
    r_max: f32,
    k: f32,
    core: f32,
    core_k: f32,
    drag: f32,
    vmax: f32,
    boundary: u32,
) {
    unsafe {
        R_MAX = if r_max > 1.0 { r_max } else { 1.0 };
        K_FORCE = k;
        CORE = if core > 0.0 { core } else { 0.0 };
        CORE_K = core_k;
        DRAG = if drag < 0.05 {
            0.05
        } else if drag > 0.999 {
            0.999
        } else {
            drag
        };
        VMAX = if vmax > 1.0 { vmax } else { 1.0 };
        BOUNDARY = boundary;
    }
}

#[no_mangle]
pub extern "C" fn pl_step(dt: f32, px: f32, py: f32, down: u32) {
    unsafe {
        let n = N;
        if n == 0 {
            return;
        }
        let dt = if dt < 0.0 {
            0.0
        } else if dt > 0.05 {
            0.05
        } else {
            dt
        };
        let w = W;
        let h = H;
        let hw = w * 0.5;
        let hh = h * 0.5;

        for i in 0..n {
            AX[i] = 0.0;
            AY[i] = 0.0;
        }

        // 手指/指针搅动
        if down != 0 {
            const STIR: f32 = 90.0;
            for i in 0..n {
                let mut dx = X[i] - px;
                let mut dy = Y[i] - py;
                if dx > hw {
                    dx -= w;
                } else if dx < -hw {
                    dx += w;
                }
                if dy > hh {
                    dy -= h;
                } else if dy < -hh {
                    dy += h;
                }
                let d = (dx * dx + dy * dy).sqrt() + 1.0;
                if d < STIR {
                    let f = (1.0 - d / STIR) * 1100.0 / d;
                    AX[i] += dx * f;
                    AY[i] += dy * f;
                }
            }
        }

        // 均匀网格做近邻搜索；格子边长不小于作用半径
        let nx = ((w / R_MAX) as usize).clamp(1, CELL_LIMIT);
        let ny = ((h / R_MAX) as usize).clamp(1, CELL_LIMIT);
        let cw = w / nx as f32;
        let ch = h / ny as f32;
        let ncells = nx * ny;
        for c in 0..ncells {
            HEAD[c] = -1;
        }
        for i in 0..n {
            let cx = ((X[i] / cw) as usize).min(nx - 1);
            let cy = ((Y[i] / ch) as usize).min(ny - 1);
            let cid = cy * nx + cx;
            NEXT[i] = HEAD[cid];
            HEAD[cid] = i as i32;
        }

        let r2max = R_MAX * R_MAX;
        let rmax = R_MAX;
        let kf = K_FORCE;
        let core = CORE;
        let core_k = CORE_K;
        let mut seen = [0usize; 9];

        for i in 0..n {
            let cx = ((X[i] / cw) as usize).min(nx - 1);
            let cy = ((Y[i] / ch) as usize).min(ny - 1);
            let ti = TY[i] as usize * TYPES;
            let mut nseen = 0usize;
            for oy in 0..3 {
                let yy = (cy + oy + ny - 1) % ny;
                for ox in 0..3 {
                    let xx = (cx + ox + nx - 1) % nx;
                    let cid = yy * nx + xx;
                    let mut dup = false;
                    for k in 0..nseen {
                        if seen[k] == cid {
                            dup = true;
                            break;
                        }
                    }
                    if dup {
                        continue;
                    }
                    seen[nseen] = cid;
                    nseen += 1;
                    let mut j = HEAD[cid];
                    while j >= 0 {
                        let ju = j as usize;
                        if ju > i {
                            let mut dx = X[ju] - X[i];
                            let mut dy = Y[ju] - Y[i];
                            if dx > hw {
                                dx -= w;
                            } else if dx < -hw {
                                dx += w;
                            }
                            if dy > hh {
                                dy -= h;
                            } else if dy < -hh {
                                dy += h;
                            }
                            let d2 = dx * dx + dy * dy;
                            if d2 <= r2max && d2 > 1e-6 {
                                let d = d2.sqrt();
                                let ux = dx / d;
                                let uy = dy / d;
                                let base = (1.0 - d / rmax) * kf;
                                let tj = TY[ju] as usize * TYPES;
                                let f = TF[ti + TY[ju] as usize] * base;
                                let r = TF[tj + TY[i] as usize] * base;
                                AX[i] += r * ux;
                                AY[i] += r * uy;
                                AX[ju] -= f * ux;
                                AY[ju] -= f * uy;
                                if d < core {
                                    let kk = (core - d) / core;
                                    let rep = kk * kk * core_k;
                                    AX[i] -= rep * ux;
                                    AY[i] -= rep * uy;
                                    AX[ju] += rep * ux;
                                    AY[ju] += rep * uy;
                                }
                            }
                        }
                        j = NEXT[ju];
                    }
                }
            }
        }

        let drag = DRAG.powf(dt);
        let vmax = VMAX;
        let vmax2 = vmax * vmax;
        for i in 0..n {
            let mut vx = (VX[i] + AX[i] * dt) * drag;
            let mut vy = (VY[i] + AY[i] * dt) * drag;
            let v2 = vx * vx + vy * vy;
            if v2 > vmax2 {
                let s = vmax / v2.sqrt();
                vx *= s;
                vy *= s;
            }
            VX[i] = vx;
            VY[i] = vy;
            let mut x = X[i] + vx * dt;
            let mut y = Y[i] + vy * dt;
            if BOUNDARY == 0 {
                if x < 0.0 {
                    x += w;
                } else if x >= w {
                    x -= w;
                }
                if y < 0.0 {
                    y += h;
                } else if y >= h {
                    y -= h;
                }
            } else {
                if x < 0.0 {
                    x = -x;
                    vx = -vx;
                } else if x > w {
                    x = 2.0 * w - x;
                    vx = -vx;
                }
                if y < 0.0 {
                    y = -y;
                    vy = -vy;
                } else if y > h {
                    y = 2.0 * h - y;
                    vy = -vy;
                }
                if x < 0.0 {
                    x = 0.0;
                } else if x > w {
                    x = w;
                }
                if y < 0.0 {
                    y = 0.0;
                } else if y > h {
                    y = h;
                }
                VX[i] = vx;
                VY[i] = vy;
            }
            X[i] = x;
            Y[i] = y;
        }
    }
}
