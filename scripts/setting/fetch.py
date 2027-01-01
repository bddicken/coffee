# Downloads the CC0 sources for the café setting into .cache/setting.
import io, json, os, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor

CACHE = os.path.join(os.path.dirname(__file__), '..', '..', '.cache', 'setting')
HDRIS = [('epping_forest_01', '4k'), ('poly_haven_studio', '2k')]
TEXTURES = [('walnut_veneer', '2k'), ('oak_veneer_01', '2k'), ('plastered_wall_03', '2k'), ('terrazzo_tiles', '1k'), ('rough_linen', '1k')]
MODELS = ['pachira_aquatica_01', 'potted_plant_04', 'ceramic_vase_02', 'modern_arm_chair_01']
ACG = ['Marble014']


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})).read()


def save(job):
    url, path = job
    path = os.path.join(CACHE, path)
    if os.path.exists(path):
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f:
        f.write(get(url))


def files(name):
    return json.loads(get(f'https://api.polyhaven.com/files/{name}'))


jobs = [(files(n)['hdri'][r]['hdr']['url'], f'hdri/{n}_{r}.hdr') for n, r in HDRIS]
for n, r in TEXTURES:
    f = files(n)
    jobs += [(f[m][r]['jpg']['url'], f'tex/{n}/{m}_{r}.jpg') for m in ('Diffuse', 'nor_gl', 'arm')]
for n in MODELS:
    g = files(n)['gltf']['1k']['gltf']
    jobs += [(g['url'], f'mod/{n}/{n}.gltf')] + [(v['url'], f'mod/{n}/{k}') for k, v in g['include'].items()]
with ThreadPoolExecutor(8) as ex:
    list(ex.map(save, jobs))
for n in ACG:
    d = os.path.join(CACHE, 'acg', n)
    if not os.path.isdir(d):
        zipfile.ZipFile(io.BytesIO(get(f'https://ambientcg.com/get?file={n}_2K-JPG.zip'))).extractall(d)
