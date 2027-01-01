# Builds the café in Blender, bakes its lighting and exports it for the viewer.
# blender -b --python scripts/setting/cafe.py -- [preview|bake]
# Coordinates below are in viewer space: meters, Y up, the machine at the origin facing +Z.
import bpy, bmesh, math, random, sys, os, json
import numpy as np
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CACHE = os.path.join(ROOT, '.cache', 'setting') + '/'
OUT = os.path.join(ROOT, 'public', 'setting') + '/'
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
MODE = ARGS[0] if ARGS else 'bake'
FAST = 'fast' in ARGS
os.makedirs(OUT, exist_ok=True)
os.makedirs(CACHE + 'bake', exist_ok=True)
random.seed(4)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


def B(x, y, z):
    return Vector((x, -z, y))


def img(p, data=False):
    i = bpy.data.images.load(p, check_existing=True)
    if data:
        i.colorspace_settings.name = 'Non-Color'
    return i


def pixels(i):
    a = np.empty(i.size[0] * i.size[1] * 4, np.float32)
    i.pixels.foreach_get(a)
    return a.reshape(i.size[1], i.size[0], 4)[::-1, :, :3].copy()  # top row first


def to_image(name, a, data=True):
    h, w = a.shape[:2]
    i = bpy.data.images.new(name, w, h, alpha=False, float_buffer=data)
    if data:
        i.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = a[::-1]
    i.pixels.foreach_set(rgba.ravel())
    return i


def save_image(i, path, fmt, quality=90):
    i.filepath_raw = path
    i.file_format = fmt
    sc.render.image_settings.quality = quality
    i.save(filepath=path, quality=quality)


# ---------------------------------------------------------------- materials
M = {}


def mat(name, color=(0.8, 0.8, 0.8), rough=0.6, tex=None, scale=1.0, maps=False, nstr=1.0, emit=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    N, L = m.node_tree.nodes, m.node_tree.links
    p = N['Principled BSDF']
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Roughness'].default_value = rough
    if emit:
        p.inputs['Emission Color'].default_value = (*emit[0], 1)
        p.inputs['Emission Strength'].default_value = emit[1]
    m['scale'] = scale
    if tex:
        t = N.new('ShaderNodeTexImage')
        t.image = img(f'{CACHE}prep/{tex}_color.jpg')
        L.new(t.outputs[0], p.inputs['Base Color'])
        if maps:
            r = N.new('ShaderNodeTexImage')
            r.image = img(f'{CACHE}prep/{tex}_orm.jpg', True)
            s = N.new('ShaderNodeSeparateColor')
            L.new(r.outputs[0], s.inputs[0])
            L.new(s.outputs[1], p.inputs['Roughness'])
            n = N.new('ShaderNodeTexImage')
            n.image = img(f'{CACHE}prep/{tex}_normal.jpg', True)
            nm = N.new('ShaderNodeNormalMap')
            nm.inputs[0].default_value = nstr
            L.new(n.outputs[0], nm.inputs[1])
            L.new(nm.outputs[0], p.inputs['Normal'])
    M[name] = m
    return m


mat('counter', tex='stone', scale=1.5, maps=True, nstr=0.25)
mat('stone', tex='stone', scale=1.5, rough=0.3)
mat('walnut', tex='walnut', scale=1.8, rough=0.5)
mat('oak', tex='oak', scale=1.8, rough=0.55)
mat('plaster', tex='plaster', scale=3.0, rough=0.9)
mat('tile', tex='tile', scale=1.2, maps=True)
mat('floor', tex='floor', scale=2.0, rough=0.45)
mat('linen', tex='linen', scale=0.4, rough=0.95)
mat('ceiling', (0.62, 0.58, 0.53), 0.9)
mat('black', (0.025, 0.024, 0.023), 0.45)
mat('glaze', (0.80, 0.77, 0.71), 0.2)
mat('clay', (0.42, 0.33, 0.25), 0.7)
mat('sage', (0.22, 0.26, 0.21), 0.25)
mat('char', (0.05, 0.047, 0.044), 0.5)
mat('kraft', (0.40, 0.28, 0.18), 0.8)
mat('coffee', (0.30, 0.14, 0.05), 0.25)
mat('soil', (0.05, 0.035, 0.025), 1.0)
mat('wood', (0.16, 0.09, 0.05), 0.5)
mat('bulb', (1, 1, 1), emit=((1.0, 0.74, 0.48), 6))

# ---------------------------------------------------------------- architecture: quads packed into one lightmap
quads = []  # dict(p=[4 corners ccw seen from outside], m, d, swap, off)


GROUP = ['room']


def quad(m, p, d=1.0, swap=False, off=(0, 0)):
    quads.append(dict(p=[Vector(v) for v in p], m=m, d=d, swap=swap, off=off, g=GROUP[0]))


def box(m, lo, hi, skip='', d=1.0, swap=False, jitter=None):
    """skip: faces to leave out, any of 'xXyYzZ' (lowercase = min side)."""
    x0, y0, z0 = map(min, lo, hi)
    x1, y1, z1 = map(max, lo, hi)
    if jitter is None:
        jitter = m in ('oak', 'walnut')
    off = (random.random(), random.random()) if jitter else (0, 0)
    F = {
        'X': [(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)],
        'x': [(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)],
        'Y': [(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)],
        'y': [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)],
        'Z': [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)],
        'z': [(x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)],
    }
    for k, p in F.items():
        if k not in skip:
            quad(m, p, d, swap, off)


def slab(m, lo, hi, r=0.005, d=2.5):
    """Countertop with a rounded top edge."""
    (x0, y0, z0), (x1, y1, z1) = lo, hi
    quad(m, [(x0 + r, y1, z1 - r), (x1 - r, y1, z1 - r), (x1 - r, y1, z0 + r), (x0 + r, y1, z0 + r)], d)
    prof = [(r * (1 - math.sin(a)), r * (1 - math.cos(a))) for a in [i / 3 * math.pi / 2 for i in range(4)]] + [(0, y1 - y0)]
    # (inset, drop) profile swept around the four sides
    for (ax, az), (bx, bz), (nx, nz) in [((x0, z1), (x1, z1), (0, 1)), ((x1, z1), (x1, z0), (1, 0)), ((x1, z0), (x0, z0), (0, -1)), ((x0, z0), (x0, z1), (-1, 0))]:
        tx, tz = (bx > ax) - (bx < ax), (bz > az) - (bz < az)
        pt = lambda cx, cz, s, ins, dr: (cx - nx * ins + tx * ins * s, y1 - dr, cz - nz * ins + tz * ins * s)
        for (i0, d0), (i1, d1) in zip(prof, prof[1:]):
            quad(m, [pt(ax, az, 1, i1, d1), pt(bx, bz, -1, i1, d1), pt(bx, bz, -1, i0, d0), pt(ax, az, 1, i0, d0)], d * 0.5)
    quad(m, [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], 0.3)


# ---------------------------------------------------------------- props: lit per vertex
props, glows = [], []


def new_obj(name, bm, m, into=props, sharp=60):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    sc.collection.objects.link(o)
    me.materials.append(M[m])
    for p in me.polygons:
        p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(sharp))
    into.append(o)
    return o


def lathe(m, prof, pos, seg=24, into=props):
    bm = bmesh.new()
    bm.loops.layers.uv.new('UVMap')
    c = B(*pos)
    rings = [[bm.verts.new(c + Vector((r * math.cos(t), r * math.sin(t), h))) for t in [i / seg * 2 * math.pi for i in range(seg)]] for r, h in prof]
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(seg):
            j = (i + 1) % seg
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_obj(m, bm, m, into)


def block(m, lo, hi, bev=0.004, into=props, rot=0.0):
    a, b = B(*lo), B(*hi)
    mn, mx = Vector(map(min, a, b)), Vector(map(max, a, b))
    dim = mx - mn
    bm = bmesh.new()
    bm.loops.layers.uv.new('UVMap')
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=dim, verts=bm.verts)
    bev = min(bev, min(dim) * 0.45)
    if bev > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bev, segments=2, profile=0.5, affect='EDGES')
    if rot:
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(rot, 3, 'Z'), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(mn + mx) / 2, verts=bm.verts)
    return new_obj(m, bm, m, into)


def smooth(pts, n=3):
    out, P = [], [pts[0]] + pts + [pts[-1]]
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = [Vector(q) for q in P[i - 1:i + 3]]
        for k in range(n):
            t = k / n
            v = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3)
            out.append((max(v.x, 0), v.y))
    return out + [pts[-1]]


def cup(m, pos, r=0.043, h=0.062, fill=False, rot=None, seg=20):
    rot = random.uniform(0, 6.28) if rot is None else rot
    prof = [(0, 0.003), (r * .5, 0.003), (r * .55, 0.001)] + smooth([(r * .58, .004), (r * .8, h * .25), (r * .95, h * .6), (r, h * .97)]) + \
        [(r - .0015, h), (r - .0035, h * .97)] + smooth([(r - .0035, h * .97), (r * .95 - .004, h * .6), (r * .8 - .005, h * .28), (r * .4, .012), (0, .011)])[1:]
    lathe(m, prof, pos, seg)
    if fill:
        lathe('coffee', [(r * .93, h * .84), (0, h * .84)], pos, seg)
    bm = bmesh.new()
    bm.loops.layers.uv.new('UVMap')
    c, R, rings = B(*pos), Matrix.Rotation(rot, 3, 'Z'), []
    for i in range(11):
        t = math.radians(-85 + 170 * i / 10)
        cc = Vector((r * .9 + math.cos(t) * r * .48, 0, h * .56 + math.sin(t) * h * .27))
        nrm = Vector((math.cos(t), 0, math.sin(t)))
        rings.append([bm.verts.new(c + R @ (cc + nrm * math.cos(k / 8 * 6.283) * .0035 + Vector((0, math.sin(k / 8 * 6.283) * .0055, 0)))) for k in range(8)])
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(8):
            bm.faces.new((r0[i], r0[(i + 1) % 8], r1[(i + 1) % 8], r1[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    new_obj('handle', bm, m)


def saucer(m, pos, r=0.072, seg=24):
    lathe(m, [(0, .004), (r * .42, .004), (r * .45, .001)] + smooth([(r * .48, .001), (r * .75, .007), (r, .016)]) + [(r * .99, .019)] +
          smooth([(r * .99, .019), (r * .7, .011), (r * .45, .008), (0, .008)])[1:], pos, seg)


def jar(m, pos, r, h, neck=0.6):
    lathe(m, [(0, .002)] + smooth([(r * .7, .002), (r, h * .3), (r * .97, h * .65), (r * neck, h * .9), (r * neck, h)]) + [(r * neck - .006, h), (r * neck - .008, h * .85), (0, h * .8)], pos)


def bowl(m, pos, r=0.08, h=0.06):
    lathe(m, [(0, .002), (r * .4, .002)] + smooth([(r * .45, .005), (r * .85, h * .4), (r, h)]) + smooth([(r - .005, h), (r * .8, h * .45), (r * .4, .012)]) + [(0, .01)], pos)


def bag(m, x, y, z):
    block(m, (x - .045, y + .001, z - .03), (x + .045, y + .16, z + .03), .012, rot=random.uniform(-.15, .15))
    block(m, (x - .045, y + .155, z - .008), (x + .045, y + .19, z + .008), .003)


loaded = {}


def model(n, pos, rot=0, s=1.0, only=None):
    if n not in loaded:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=f'{CACHE}mod/{n}/{n}.gltf')
        new = [o for o in bpy.data.objects if o not in before]
        for o in new:
            for c in o.users_collection:
                c.objects.unlink(o)
        for o in new:
            if o.type == 'MESH':
                for slot in o.material_slots:
                    p = next((nd for nd in slot.material.node_tree.nodes if nd.type == 'BSDF_PRINCIPLED'), None)
                    if p:  # diffuse bakes need dielectric surfaces
                        for l in list(p.inputs['Metallic'].links):
                            slot.material.node_tree.links.remove(l)
                        p.inputs['Metallic'].default_value = 0
        loaded[n] = new
    objs = [o for o in loaded[n] if o.type == 'MESH' and (not only or o.name.endswith(only))]
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    mn, mx = Vector(map(min, *pts)), Vector(map(max, *pts))
    base = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
    T = Matrix.Translation(B(*pos)) @ Matrix.Rotation(rot, 4, 'Z') @ Matrix.Scale(s, 4) @ Matrix.Translation(-base)
    for o in objs:
        c = o.copy()
        c.data = o.data.copy()
        c.parent = None
        c.matrix_world = T @ o.matrix_world
        sc.collection.objects.link(c)
        props.append(c)
    return mx - mn


# ---------------------------------------------------------------- layout
FL, CE = -0.92, 2.4
X0, X1, Z0, Z1 = -3.2, 4.0, -2.1, 5.2
CX0, CX1, CZ0, CZ1 = -1.9, 3.0, -0.40, 0.60

# Bar counter
slab('counter', (CX0, -0.04, CZ0), (CX1, 0, CZ1))
box('walnut', (CX0 + .03, FL, CZ0 + .03), (CX1 - .03, -0.04, CZ1 - .06), 'yY', 0.6)
x = CX0 + .035
while x < CX1 - .07:
    box('walnut', (x, FL + .08, CZ1 - .06), (x + .036, -0.07, CZ1 - .045), 'zyY', 0.8)
    x += .05
z = CZ0 + .04
while z < CZ1 - .1:
    box('walnut', (CX0 + .015, FL + .08, z), (CX0 + .03, -0.07, z + .036), 'XyY', 0.6)
    z += .05
saucer('glaze', (-0.60, 0, 0.14), seg=48)
cup('glaze', (-0.60, 0.008, 0.14), fill=True, rot=2.7, seg=48)
near = props[:]
props.clear()

# Room shell
quad('floor', [(X0, FL, Z1), (X1, FL, Z1), (X1, FL, Z0), (X0, FL, Z0)], 0.5)
quad('ceiling', [(X0, CE, Z0), (X1, CE, Z0), (X1, CE, Z1), (X0, CE, Z1)], 0.3)
quad('plaster', [(X1, FL, Z0), (X1, FL, Z1), (X1, CE, Z1), (X1, CE, Z0)], 0.5)


def window_wall(axis, at, a0, a1, openings, out, sill=-0.35, head=2.0, mull=0.9, d=0.6):
    """axis 'x': wall runs along x at z=at. `out` is the sign pointing outside."""
    inner = {('x', -1): 'z', ('x', 1): 'Z', ('z', -1): 'x', ('z', 1): 'X'}[(axis, out)]

    def bx(m, u0, u1, y0, y1, d0, d1, skip='', dd=d):
        d0, d1 = sorted((at + out * d0, at + out * d1))
        if axis == 'x':
            box(m, (u0, y0, d0), (u1, y1, d1), skip, dd)
        else:
            box(m, (d0, y0, u0), (d1, y1, u1), skip, dd)
    lo, hi = ('x', 'X') if axis == 'x' else ('z', 'Z')
    T = 0.22
    u = a0
    for o0, o1 in openings:
        if o0 > u:
            bx('plaster', u, o0, FL, CE, 0, T, inner + 'yY' + (lo if u == a0 else ''))
        bx('plaster', o0, o1, FL, sill, 0, T, inner + 'y' + lo + hi)
        bx('plaster', o0, o1, head, CE, 0, T, inner + 'Y' + lo + hi)
        f, k = .04, inner + 'yY'
        bx('black', o0, o1, sill, sill + f, .08, .13, k + lo + hi, .5)
        bx('black', o0, o1, head - f, head, .08, .13, k + lo + hi, .5)
        n = max(1, round((o1 - o0) / mull))
        for i in range(n + 1):
            c = o0 + f / 2 + (o1 - o0 - f) * i / n
            bx('black', c - f / 2, c + f / 2, sill + f, head - f, .08, .13, k, .5)
        bx('black', o0, o1, 1.4, 1.4 + f * .8, .085, .125, inner + lo + hi, .5)
        u = o1
    if u < a1:
        bx('plaster', u, a1, FL, CE, 0, T, inner + 'yY' + hi)


WX = -1.6
window_wall('x', Z0, X0, X1, [(X0 + .25, WX)], -1, d=1.0)
window_wall('z', X0, Z0, Z1, [(Z0 + .35, 1.3), (1.9, 4.8)], -1)
window_wall('x', Z1, X0, X1, [(X0 + .4, 0.4), (1.3, X1 - .5)], 1, d=0.4)

# Back bar
GROUP[0] = 'backbar'
BX0, BZ = WX + .2, Z0 + .6
box('stone', (BX0, -0.04, Z0), (X1, 0, BZ), 'zX', 1.5)
box('walnut', (BX0 + .02, FL, Z0), (X1, -0.04, BZ - .05), 'zXyY', 0.8)
x = BX0 + .02
while x < X1 - .2:
    box('walnut', (x + .003, FL + .1, BZ - .05), (min(x + .6, X1) - .003, -0.07, BZ - .03), 'z', 1.2)
    x += .6
quad('tile', [(BX0, 0, Z0 + .01), (X1, 0, Z0 + .01), (X1, 0.70, Z0 + .01), (BX0, 0.70, Z0 + .01)], 3.0)
for sy in (0.70, 1.12):
    box('oak', (BX0, sy, Z0), (X1, sy + .045, Z0 + .27), 'zX', 1.5, swap=True)


def row(x, y, z, n, m='glaze', r=.043, h=.062, dx=.12):
    for i in range(n):
        cup(m, (x + i * dx, y, z), r, h)


def stack(x, y, z, n, m='glaze', r=.075):
    for i in range(n):
        saucer(m, (x, y + i * .012, z), r)


s1, s2, sz, x = 0.745, 1.165, Z0 + .14, BX0 + .2
row(x, s1, sz, 5)
stack(x + .75, s1, sz, 5)
stack(x + .93, s1, sz, 4)
jar('clay', (x + 1.3, s1, sz), .07, .2)
jar('char', (x + 1.48, s1, sz), .06, .15)
row(x + 1.9, s1, sz, 4, 'sage')
row(x + 2.7, s1, sz, 6, 'glaze', .035, .055, .1)
for i in range(3):
    bowl('clay', (x + 3.5, s1 + i * .025, sz))
jar('glaze', (x + 3.9, s1, sz), .08, .24)
row(x + 4.2, s1, sz, 5, 'char')
for i in range(5):
    bag('kraft', x + .1 + i * .13, s2, sz)
jar('sage', (x + 1.0, s2, sz), .08, .22, .5)
jar('glaze', (x + 1.2, s2, sz), .06, .16)
for i in range(3):
    bowl('glaze', (x + 1.6, s2 + i * .025, sz), .1, .07)
row(x + 2.0, s2, sz, 5, 'clay', .04, .09, .11)
for i in range(4):
    bag('char', x + 2.8 + i * .13, s2, sz)
jar('clay', (x + 3.6, s2, sz), .09, .26, .5)
stack(x + 4.0, s2, sz, 6, 'sage')

for i in range(4):
    for j in range(2):
        cup('glaze', (BX0 + .3 + i * .11, 0, Z0 + .2 + j * .12))
model('potted_plant_04', (BX0 + 1.05, 0, Z0 + .25), 0.5, 1.4)
model('ceramic_vase_02', (BX0 + 2.6, 0, Z0 + .25), 0, 0.8)
for i in range(3):
    jar(['clay', 'glaze', 'char'][i], (BX0 + 3.3 + i * .2, 0, Z0 + .2), .075, .2 - i * .03, .9)
for i in range(3):
    bowl('glaze', (BX0 + 1.75, i * .03, Z0 + .22), .11, .07)
jar('kraft', (BX0 + 2.05, 0, Z0 + .18), .06, .22, .7)
backprops = props[:]
props.clear()
GROUP[0] = 'room'


def tree(pos, k='d', s=1.0, rot=0):
    x, y, z = pos
    lathe('clay', [(0, .002), (.16, .002), (.17, .01), (.2, .2), (.22, .42), (.205, .42), (.2, .38)], pos, 32)
    lathe('soil', [(.2, .38), (0, .38)], pos, 32)
    model('pachira_aquatica_01', (x, y + .36, z), rot, s, '_' + k)


tree((X0 + .55, FL, 1.6), 'd', 1.0)
tree((X0 + .65, FL, 4.5), 'c', 1.3, 1)


def table(x, z, rot=0):
    lathe('black', [(0, .002), (.24, .002), (.24, .015), (.03, .03), (.03, .72)], (x, FL, z))
    lathe('wood', [(0, .72), (.38, .72), (.38, .75), (0, .75)], (x, FL, z), 40)
    for a in (rot, rot + math.pi):
        model('modern_arm_chair_01', (x + math.sin(a) * .85, FL, z + math.cos(a) * .85), a + math.pi, .85)


table(-1.9, 2.7, 1.2)
table(1.0, 3.7, 1.57)
table(2.6, 2.3, 0.3)


def pendant(x, z, y=1.3):
    lathe('black', [(.004, y + .12), (.004, CE)], (x, 0, z), 6)
    lathe('black', [(0, y + .11), (.03, y + .11), (.025, y + .15), (0, y + .16)], (x, 0, z), 16)
    lathe('bulb', [(max(.13 * math.sin(t), 0), y - .13 * math.cos(t) * .9) for t in [i / 12 * math.pi for i in range(13)]], (x, 0, z), 24, glows)


for px, pz in [(-1.9, 2.7), (1.0, 3.7), (2.6, 2.3)]:
    pendant(px, pz, 1.15)

# Bench and a framed print on the right wall
box('walnut', (X1 - .5, FL, 0.6), (X1, FL + .42, 4.6), 'Xy', 0.5)
box('linen', (X1 - .5, FL + .42, 0.6), (X1, FL + .5, 4.6), 'Xy', 0.5)
for fz in (1.2, 2.8):
    box('oak', (X1 - .03, 0.2, fz), (X1, 1.2, fz + .75), 'X', 0.6)
    box('linen', (X1 - .035, 0.24, fz + .04), (X1 - .03, 1.16, fz + .71), 'X', 0.6)

# ---------------------------------------------------------------- lightmap atlas and mesh
LM = 1024 if FAST else 2048
PAD = 3


def pack(scale):
    rects = []
    for i, q in enumerate(quads):
        p = q['p']
        w, h = (p[1] - p[0]).length * q['d'] * scale, (p[3] - p[0]).length * q['d'] * scale
        rects.append((max(4, round(h)), max(4, round(w)), i))
    rects.sort(reverse=True)
    x = y = rowh = 0
    place = {}
    for h, w, i in rects:
        if w + 2 * PAD > LM:
            return None
        if x + w + 2 * PAD > LM:
            x, y, rowh = 0, y + rowh, 0
        if y + h + 2 * PAD > LM:
            return None
        place[i] = (x + PAD, y + PAD, w, h)
        x += w + 2 * PAD
        rowh = max(rowh, h + 2 * PAD)
    return place


area = sum((q['p'][1] - q['p'][0]).length * (q['p'][3] - q['p'][0]).length * q['d'] ** 2 for q in quads)
scale = math.sqrt(LM * LM / area)
while not (place := pack(scale)):
    scale *= 0.95
print('lightmap px/m', scale)


def build(name, idx):
    bm = bmesh.new()
    uv0, uv1 = bm.loops.layers.uv.new('UVMap'), bm.loops.layers.uv.new('lm')
    mats = []
    for i in idx:
        q = quads[i]
        if q['m'] not in mats:
            mats.append(q['m'])
        f = bm.faces.new([bm.verts.new(B(*v)) for v in q['p']])
        f.material_index = mats.index(q['m'])
        f.normal_update()
        n = f.normal
        ax = max(range(3), key=lambda k: abs(n[k]))
        s = M[q['m']]['scale']
        rx, ry, rw, rh = place[i]
        for l, v, (a, b) in zip(f.loops, q['p'], [(0, 0), (1, 0), (1, 1), (0, 1)]):
            c = l.vert.co
            tu, tv = [(c.y, c.z), (c.x, c.z), (c.x, c.y)][ax]
            if q['swap']:
                tu, tv = tv, tu
            l[uv0].uv = (tu / s + q['off'][0], tv / s + q['off'][1])
            l[uv1].uv = ((rx + a * rw) / LM, (ry + b * rh) / LM)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(M[m])
    o = bpy.data.objects.new(name, me)
    sc.collection.objects.link(o)
    return o


room = build('room', [i for i, q in enumerate(quads) if q['m'] != 'counter' and q['g'] == 'room'])
backbar = build('backbar', [i for i, q in enumerate(quads) if q['g'] == 'backbar'])
counter = build('counter', [i for i, q in enumerate(quads) if q['m'] == 'counter'])
ARCH = (room, backbar, counter)


def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
        if o.data.uv_layers:
            o.data.uv_layers[0].name = 'UVMap'
        for a in list(o.data.color_attributes):
            o.data.color_attributes.remove(a)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o


prop = join(props, 'props')
cupset = join(near, 'cup')
PROPS = (prop, cupset, join(backprops, 'backbar_props'))
glow = join(glows, 'glow')

# ---------------------------------------------------------------- lighting
LUM = np.array([.2126, .7152, .0722], np.float32)


# Daylight outside: a real HDRI, turned so its bright side faces the left windows and tamed into soft light.
sky = pixels(img(CACHE + 'hdri/epping_forest_01_4k.hdr'))
H, W = sky.shape[:2]
L = sky @ LUM
col = np.minimum(L, 20)[H // 8:H // 2].sum(0)
col = np.convolve(np.tile(col, 3), np.ones(W // 8), 'same')[W:2 * W]
want = (math.atan2(0.3, -1.0) / (2 * math.pi) + 0.5) * W
sky = np.roll(sky, int(want - np.argmax(col)), 1)
Wt = np.cos((0.5 - (np.arange(H) + .5) / H) * np.pi)[:, None] * np.ones(W)
L = sky @ LUM
sky *= 1.0 / ((L * Wt)[:H // 2].sum() / Wt[:H // 2].sum())
L = sky @ LUM
sky *= ((L / (1 + L / 6)) / np.maximum(L, 1e-5))[..., None]
L = sky @ LUM
sky = L[..., None] + (sky - L[..., None]) * 0.75
sky = sky * 1.1 + np.array([.05, .055, .06], np.float32)  # a little haze, as through glass
SKY = 1.5
sky *= SKY

w = bpy.data.worlds.new('w')
sc.world = w
w.use_nodes = True
env = w.node_tree.nodes.new('ShaderNodeTexEnvironment')
env.image = to_image('sky', sky)
w.node_tree.links.new(env.outputs[0], w.node_tree.nodes['Background'].inputs[0])


def area_light(pos, target, sx, sy, power, color=(1, .97, .93)):
    l = bpy.data.lights.new('a', 'AREA')
    l.shape, l.size, l.size_y, l.energy, l.color = 'RECTANGLE', sx, sy, power, color
    o = bpy.data.objects.new('a', l)
    sc.collection.objects.link(o)
    o.location = B(*pos)
    o.rotation_euler = (B(*target) - B(*pos)).to_track_quat('-Z', 'Y').to_euler()
    o.visible_camera = False
    o.visible_glossy = False
    return o


KEY = Vector((-0.85, 0.42, 0.30)).normalized()
sun = bpy.data.lights.new('sun', 'SUN')
sun.energy, sun.angle, sun.color = 3.0, math.radians(10), (1, .90, .78)
so = bpy.data.objects.new('sun', sun)
sc.collection.objects.link(so)
so.rotation_euler = (-B(*KEY)).to_track_quat('-Z', 'Y').to_euler()
area_light((X0 + .05, 0.9, -0.2), (0, 0.2, -0.2), 2.8, 2.2, 200, (0.96, .98, 1))
area_light((-1.2, 0.9, Z1 - .05), (-1.2, 0.2, 0), 3.0, 2.2, 40, (0.96, .98, 1))
for sy in (0.70, 1.12):  # strip lights under the shelves
    mid = (BX0 + X1) / 2
    area_light((mid, sy - .01, Z0 + .2), (mid, sy - 1, Z0 + .05), X1 - BX0 - .1, .03, 60, (1, .66, .38))
for px in (-0.6, 0.8, 2.2, 3.4):
    area_light((px, CE - .3, -0.9), (px, 0.3, Z0), .6, .6, 30, (1, .78, .56))

sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.max_bounces = 6
sc.cycles.diffuse_bounces = 4
sc.cycles.glossy_bounces = 3
sc.cycles.sample_clamp_indirect = 8
sc.cycles.use_denoising = True
sc.view_settings.view_transform = 'AgX'
sc.view_settings.look = 'AgX - Medium High Contrast'

cd = bpy.data.cameras.new('c')
co = bpy.data.objects.new('c', cd)
sc.collection.objects.link(co)
sc.camera = co


def render(path, w, h, spp):
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.cycles.samples = spp
    sc.render.image_settings.file_format = 'PNG'
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


if MODE == 'preview':
    cd.sensor_fit, cd.angle_y = 'VERTICAL', math.radians(40)
    pos = [float(v) for v in os.environ.get('POS', '0.75,0.55,1.4').split(',')]
    co.location = B(*pos)
    co.rotation_euler = (B(0, 0.22, 0) - co.location).to_track_quat('-Z', 'Y').to_euler()
    render(CACHE + 'preview.png', 800, 500, 32)
    sys.exit()

# ---------------------------------------------------------------- bake
BK = CACHE + 'bake/'


def select(*objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def denoise(a):
    s = bpy.data.scenes.new('dn')
    ng = bpy.data.node_groups.new('dn', 'CompositorNodeTree')
    s.compositing_node_group = ng
    ng.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    n, d, o = ng.nodes.new('CompositorNodeImage'), ng.nodes.new('CompositorNodeDenoise'), ng.nodes.new('NodeGroupOutput')
    n.image = to_image('noisy', a)
    ng.links.new(n.outputs[0], d.inputs[0])
    ng.links.new(d.outputs[0], o.inputs[0])
    s.collection.objects.link(co)
    s.camera = co
    s.render.engine, s.cycles.samples = 'CYCLES', 1
    s.render.resolution_y, s.render.resolution_x = a.shape[:2]
    s.render.image_settings.file_format = 'OPEN_EXR'
    s.render.filepath = BK + 'dn.exr'
    with bpy.context.temp_override(scene=s):
        bpy.ops.render.render(write_still=True, scene=s.name)
    r = bpy.data.images.load(BK + 'dn.exr', check_existing=False)
    return pixels(r)


if 'reuse' not in ARGS:
    lm = bpy.data.images.new('lm', LM, LM, alpha=False, float_buffer=True)
    for m in {m for o in ARCH for m in o.data.materials}:
        n = m.node_tree.nodes.new('ShaderNodeTexImage')
        n.image = lm
        m.node_tree.nodes.active = n
    sc.cycles.samples = 16 if FAST else 48
    sc.cycles.use_adaptive_sampling = False
    select(*ARCH)
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, uv_layer='lm', margin=PAD, margin_type='EXTEND', use_clear=True)
    raw = pixels(lm)
    np.save(BK + 'lm.npy', denoise(np.minimum(raw, 30)))

    for o in PROPS:
        ca = o.data.color_attributes.new('irr', 'FLOAT_COLOR', 'POINT')
        o.data.color_attributes.active_color = ca
    sc.cycles.samples = 32 if FAST else 128
    select(*PROPS)
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, target='VERTEX_COLORS', use_clear=True)
    for o in PROPS:
        me = o.data
        c = np.empty(len(me.vertices) * 4, np.float32)
        me.color_attributes['irr'].data.foreach_get('color', c)
        c = np.minimum(c.reshape(-1, 4)[:, :3], 20)
        e = np.empty(len(me.edges) * 2, np.int32)
        me.edges.foreach_get('vertices', e)
        e = e.reshape(-1, 2)
        for _ in range(3):  # relax sampling noise along the surface
            acc, cnt = c * 2, np.full(len(c), 2.0)
            np.add.at(acc, e[:, 0], c[e[:, 1]]); np.add.at(acc, e[:, 1], c[e[:, 0]])
            np.add.at(cnt, e[:, 0], 1); np.add.at(cnt, e[:, 1], 1)
            c = acc / cnt[:, None]
        np.save(BK + o.name + '.npy', c.astype(np.float32))

lm = np.load(BK + 'lm.npy')

# Exposure: put the countertop around the machine at a fixed level.
top = next(i for i, q in enumerate(quads) if q['m'] == 'counter')
rx, ry, rw, rh = place[top]
u, v = rx + int((0 - CX0) / (CX1 - CX0) * rw), LM - 1 - (ry + int((CZ1 - 0) / (CZ1 - CZ0) * rh))
level = float((lm[v - rh // 4:v + rh // 4, u - rw // 10:u + rw // 10] @ LUM).mean())
GAIN = 0.85 / level
print('counter irradiance', level, 'gain', GAIN)


def srgb(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)


def save_ldr(a, name, peak, q=92):
    save_image(to_image(name, srgb(a / peak), data=False), OUT + name, 'JPEG', q)
    return peak


lm = lm * GAIN
meta = {'lightmap': save_ldr(lm, 'lightmap.jpg', float(np.percentile(lm[lm.sum(-1) > 0], 99.7)))}

irr = {o.name: np.load(BK + o.name + '.npy') * GAIN for o in PROPS}
peak = float(np.percentile(np.concatenate(list(irr.values())), 99.5))
meta['vertex'] = peak
for o in PROPS:
    me = o.data
    if 'irr' in me.color_attributes:
        me.color_attributes.remove(me.color_attributes['irr'])
    ca = me.color_attributes.new('irr', 'FLOAT_COLOR', 'POINT')
    c = np.ones((len(me.vertices), 4), np.float32)
    c[:, :3] = np.sqrt(np.clip(irr[o.name] / peak, 0, 1))
    ca.data.foreach_set('color', c.ravel())
    me.color_attributes.active_color = ca
    me.color_attributes.render_color_index = 0

# Outside view, only needed through the windows.
small = sky.reshape(1024, 2, 2048, 2, 3).mean((1, 3)) * GAIN
meta['outside'] = save_ldr(small, 'outside.jpg', float(np.percentile(small, 99.5)), 85)

# The viewer's key light keeps the sun's bearing but sits higher, like a broad window.
meta.update(key=list(Vector((KEY.x, 0.9, KEY.z)).normalized()),
            glow={k: [c * M[k].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value * GAIN
                      for c in M[k].node_tree.nodes['Principled BSDF'].inputs['Emission Color'].default_value[:3]] for k in ('bulb',)}, backbar=BZ)
json.dump(meta, open(OUT + 'cafe.json', 'w'), indent=1)

# Export geometry. Drop maps the viewer will not use on background props.
for o in ARCH:
    for m in o.data.materials:
        for n in list(m.node_tree.nodes):
            if n.type == 'TEX_IMAGE' and n.image and n.image.name == 'lm':
                m.node_tree.nodes.remove(n)
for m in {m for o in PROPS for m in o.data.materials}:
    if m.name in M:
        continue
    p = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    for n in m.node_tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image.size[0] > 512:
            n.image.scale(512, 512)
    for k in ('Normal', 'Roughness'):
        for l in list(p.inputs[k].links):
            m.node_tree.links.remove(l)
    p.inputs['Roughness'].default_value = 0.6
select(*ARCH, *PROPS, glow)
bpy.ops.export_scene.gltf(filepath=OUT + 'cafe.glb', use_selection=True, export_vertex_color='ACTIVE', export_image_format='JPEG',
                          export_image_quality=85, export_draco_mesh_compression_enable=True, export_draco_texcoord_quantization=14,
                          export_draco_position_quantization=16, export_animations=False)
