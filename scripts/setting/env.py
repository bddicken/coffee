# Grades a photographed interior into the environment that lights the model and writes public/setting/env.jpg.
import math, os
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
CACHE = os.path.join(ROOT, '.cache', 'setting')
LUM = np.array([.2126, .7152, .0722])


def read_hdr(path):
    b = open(path, 'rb').read()
    i = b.index(b'-Y ')
    j = b.index(b'\n', i)
    _, H, _, W = b[i:j].split()
    H, W, i = int(H), int(W), j + 1
    out = np.zeros((H, 4, W), np.uint8)
    for y in range(H):
        i += 4
        row = bytearray()
        while len(row) < 4 * W:
            c = b[i]; i += 1
            if c > 128:
                row += bytes([b[i]]) * (c - 128); i += 1
            else:
                row += b[i:i + c]; i += c
        out[y] = np.frombuffer(row, np.uint8).reshape(4, W)
    o = out.transpose(0, 2, 1).astype(np.float64)
    return o[..., :3] * np.exp2(o[..., 3:] - 136)


def mean(a, w):
    return ((a @ LUM) * w).sum() / w.sum()


def blur(a, sigma):
    H, W = a.shape
    fy, fx = np.fft.fftfreq(2 * H)[:, None], np.fft.fftfreq(W)[None]
    g = np.exp(-2 * np.pi ** 2 * (fx ** 2 + fy ** 2) * sigma ** 2)
    return np.real(np.fft.ifft2(np.fft.fft2(np.concatenate([a, a[::-1]])) * g))[:H]


env = read_hdr(f'{CACHE}/hdri/poly_haven_studio_2k.hdr')
H, W, _ = env.shape
lat = (0.5 - (np.arange(H) + .5) / H) * np.pi
w = np.cos(lat)[:, None] * np.ones(W)

# Turn the room so the default view finds a mix of bright and dark shapes in the front panel.
env = np.roll(env, int(-225 / 360 * W), 1)

# Viewers look down at the machine, so lower the horizon to keep the room in vertical panels.
drop = math.radians(10)
src = np.where(lat > -drop, (lat + drop) / (np.pi / 2 + drop), (lat + drop) / (np.pi / 2 - drop)) * np.pi / 2
r = np.clip((0.5 - src / np.pi) * H - 0.5, 0, H - 1.001)
i, t = r.astype(int), (r % 1)[:, None, None]
env = env[i] * (1 - t) + env[i + 1] * t

# Mostly neutral color with a touch of warmth.
cast = (np.minimum(env, 5) * w[..., None]).sum((0, 1))
env = env / (cast / (cast @ LUM))
L = np.maximum(env @ LUM, 1e-4)
tint = 1 + (env / L[..., None] - 1) * 0.3
L *= 0.4 / np.exp((np.log(L) * w).sum() / w.sum())

# Even out broad differences around the room and deepen local contrast, so no viewing angle goes flat or black.
log = np.log(np.minimum(L, 4))
broad = blur(log, W / 12)
L = 0.4 * np.exp((log - broad) * 1.8 + (broad - math.log(0.4)) * 0.4) + np.maximum(L - 4, 0) * 0.3
L = 6 * (1 - np.exp(-L / 6))
env = tint * L[..., None] * np.array([1.0, 0.98, 0.95])

# The countertop fills the steepest downward reflections.
k = np.clip((-np.degrees(lat) - 40) / 20, 0, 1)[:, None, None]
k = k * k * (3 - 2 * k)
env = env * (1 - k) + np.array([0.62, 0.58, 0.52]) * k
env *= 0.55 / mean(env, w)

# The range is narrow enough for an 8-bit image; the viewer multiplies it back by PEAK.
PEAK = 6.0
a = np.clip(env / PEAK, 0, 1)
a = np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)
Image.fromarray((a * 255 + 0.5).astype(np.uint8)).save(f'{ROOT}/public/setting/env.jpg', quality=92, subsampling=0)
