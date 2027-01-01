# Prepares the surface textures used by cafe.py. Needs numpy and Pillow.
import os
import numpy as np
from PIL import Image

CACHE = os.path.join(os.path.dirname(__file__), '..', '..', '.cache', 'setting')
OUT = os.path.join(CACHE, 'prep')
os.makedirs(OUT, exist_ok=True)


def load(path, size):
    return np.asarray(Image.open(os.path.join(CACHE, path)).convert('RGB').resize((size, size), Image.LANCZOS)).astype(np.float32) / 255


def save(name, a, q=88):
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/{name}.jpg', quality=q, subsampling=0 if 'normal' in name else 2)


def orm(ao, rough):
    return np.stack([ao, rough, np.zeros_like(rough)], -1)


def ph(name, m, res, size):
    return load(f'tex/{name}/{m}_{res}.jpg', size)


# Solid oak countertop with a satin oil finish. Turned so the grain runs along the counter.
oak = lambda m, s: np.rot90(ph('oak_veneer_01', m, '2k', s))
c = oak('Diffuse', 2048)
save('top_color', c * np.array([1.06, 1.05, 1.04]), 90)
r = oak('arm', 1024)[..., 1]
r = (r - r.mean()) / (r.std() + 1e-4)
save('top_orm', orm(np.ones_like(r), np.clip(0.28 + 0.05 * r, 0.18, 0.42)))
n = oak('nor_gl', 1024)
save('top_normal', np.stack([1 - n[..., 1], n[..., 0], n[..., 2]], -1))

for name, src, res, tint in [('walnut', 'walnut_veneer', '2k', (0.66, 0.6, 0.56)), ('oak', 'oak_veneer_01', '2k', (0.95, 0.9, 0.85)),
                             ('floor', 'terrazzo_tiles', '1k', (0.9, 0.86, 0.8)), ('linen', 'rough_linen', '1k', None)]:
    c = ph(src, 'Diffuse', res, 1024)
    if tint is None:
        c = (0.62 + (c.mean(-1, keepdims=True) - c.mean()) * 1.5) * np.array([1.0, 0.93, 0.84])
    else:
        c = c * np.array(tint)
    save(f'{name}_color', c)

# Limewash plaster.
p = ph('plastered_wall_03', 'Diffuse', '2k', 1024)
save('plaster_color', (0.8 + (p - p.mean((0, 1))) * 0.5) * np.array([1.0, 0.94, 0.86]))

# Handmade glazed tile, 1.2 m square of 7.5 x 20 cm vertical tiles.
S, SIZE, C, R = 1024, 1.2, 16, 6
rng = np.random.default_rng(7)


def noise(f, seed):
    w = np.random.default_rng(seed).standard_normal((S, S))
    fy = np.fft.fftfreq(S)[:, None] * S
    fx = np.fft.fftfreq(S)[None, :] * S
    n = np.real(np.fft.ifft2(np.fft.fft2(w) * np.exp(-(fx ** 2 + fy ** 2) / (2 * f * f))))
    return n / n.std()


y, x = np.mgrid[0:S, 0:S] / S
u, v = ((x + noise(20, 1) * 0.0004) * C) % C, ((y + noise(20, 2) * 0.0004) * R) % R
ci, ri = u.astype(int) % C, v.astype(int) % R
fu, fv = u - np.floor(u), v - np.floor(v)
tw, th = SIZE / C, SIZE / R
d = np.minimum(np.minimum(fu, 1 - fu) * tw, np.minimum(fv, 1 - fv) * th) - 0.0012
rnd = rng.random((R, C, 5))[ri, ci]
prof = 1 - (1 - np.clip(d / 0.004, 0, 1)) ** 2
inside = np.clip(d / 0.0008 + 0.5, 0, 1)
wave = noise(14, 3) * 0.6 + noise(40, 4) * 0.25
tilt = (rnd[..., 0] - .5) * (fu - .5) * tw * 0.03 + (rnd[..., 1] - .5) * (fv - .5) * th * 0.02
h = prof * 0.0015 + (wave * 0.00035 + tilt + np.sin(fu * np.pi) * np.sin(fv * np.pi) * 0.0006) * prof
gy, gx = np.gradient(h, SIZE / S)
n = np.stack([-gx, gy, np.ones_like(h)], -1)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
base = np.array([0.30, 0.345, 0.32])
shade = (0.94 + 0.12 * rnd[..., 2]) * (1 + 0.035 * noise(30, 6) + 0.02 * noise(120, 8)) * (0.85 + 0.15 * np.clip(d / 0.008, 0, 1))
col = base * shade[..., None] * (1 + (rnd[..., 3:4] - .5) * np.array([0.08, 0, -0.08]))
grout = np.array([0.37, 0.38, 0.355])
save('tile_color', col * inside[..., None] + grout * (1 - inside[..., None]))
save('tile_normal', n * .5 + .5)
rough = (0.12 + 0.08 * rnd[..., 4] + 0.03 * noise(60, 10)) * inside + 0.9 * (1 - inside)
save('tile_orm', orm(0.6 + 0.4 * np.clip((d + 0.001) / 0.004, 0, 1), rough))
