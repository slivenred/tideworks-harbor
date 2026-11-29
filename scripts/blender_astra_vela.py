"""Build Vela in metres. Run Blender in background with --python FILE -- OUTPUT.glb."""
import json
import math
import os
from pathlib import Path
import sys
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Vector

PI, TAU = math.pi, math.tau
sin, cos, exp, sqrt = math.sin, math.cos, math.exp, math.sqrt
HEIGHT = 1.72


def lerp(a, b, t):
    return a + (b - a) * t


def profile(rows, z):
    for low, high in zip(rows, rows[1:]):
        if z <= high[0]:
            t = max(0, (z - low[0]) / (high[0] - low[0]))
            return tuple(lerp(a, b, t) for a, b in zip(low[1:], high[1:]))
    return rows[-1][1:]


def material(name, color, roughness, metal=0, alpha=1):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.diffuse_color = (*color, alpha)
    shader = mat.node_tree.nodes.get("Principled BSDF")
    for key, value in (("Base Color", (*color, 1)), ("Roughness", roughness),
                       ("Metallic", metal), ("Alpha", alpha)):
        shader.inputs[key].default_value = value
    if alpha < 1:
        mat.surface_render_method = 'BLENDED'
    return mat


def color_tile(mat, name, linear_rgb):
    """Pack a linear-light paint field as an sRGB PNG without external tools."""
    import struct
    import zlib

    height,width=linear_rgb.shape[:2]
    srgb=np.where(linear_rgb<=.0031308,12.92*linear_rgb,
                  1.055*np.maximum(linear_rgb,0)**(1/2.4)-.055)
    pixels=np.uint8(np.clip(srgb*255+.5,0,255))
    def chunk(tag,payload):
        return (struct.pack(">I",len(payload))+tag+payload+
                struct.pack(">I",zlib.crc32(tag+payload)))
    scanlines=b"".join(b"\0"+row.tobytes() for row in pixels[::-1])
    data=(b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">2I5B",width,height,8,2,0,0,0))+
          chunk(b"IDAT",zlib.compress(scanlines))+chunk(b"IEND",b""))
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/(name+".png")
        path.write_bytes(data)
        image=bpy.data.images.load(str(path))
        image.pack()
    node=mat.node_tree.nodes.new('ShaderNodeTexImage')
    node.image=image
    shader=mat.node_tree.nodes.get("Principled BSDF")
    mat.node_tree.links.new(node.outputs["Color"],shader.inputs["Base Color"])


def normal_tile(mat, kind, strength):
    """Differentiate periodic height fields into tangent-space normals for glTF."""
    n = 512
    y, x = np.mgrid[0:n, 0:n] * TAU / n
    if kind == 'foil':
        grain = 20*x + 7*y + 1.9*np.sin(4*y - 2*x)
        h = .48*np.sin(grain + np.sin(7*y)) + .28*np.cos(35*y + 14*x + 2*np.sin(5*x))
        h += .11*np.sin(67*x - 42*y + 3*np.cos(4*x - 2*y))
    else:
        over = np.cos(28*x) * np.cos(28*y)
        h = .65*((1 + over)*np.cos(56*x) + (1 - over)*np.cos(56*y))
    dx = (np.roll(h, 1, 1) - np.roll(h, -1, 1))
    dy = (np.roll(h, 1, 0) - np.roll(h, -1, 0))
    normal = np.stack((dx, dy, np.ones_like(h)), axis=-1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    rgba = np.ones((n, n, 4), dtype=np.float32)
    rgba[:, :, :3] = normal * .5 + .5
    img = bpy.data.images.new(kind + " • tangent normal", n, n, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(rgba.ravel())
    img.pack()
    tree = mat.node_tree
    tex = tree.nodes.new('ShaderNodeTexImage')
    tex.image = img
    node = tree.nodes.new('ShaderNodeNormalMap')
    node.inputs['Strength'].default_value = strength
    tree.links.new(tex.outputs['Color'], node.inputs['Color'])
    tree.links.new(node.outputs['Normal'], tree.nodes.get("Principled BSDF").inputs['Normal'])


# Keep small pattern pieces together during subdivision. Each grid retains
# its own face-corner UVs, including both sides of every cylindrical UV seam.
class Pattern:
    def __init__(self):
        self.vertices, self.faces, self.uvs = [], [], []

    def grid(self, rows, wrap=True, caps=True, cyclic=False, repeat=(1, 1)):
        m, n = len(rows), len(rows[0])
        start = len(self.vertices)
        self.vertices.extend(p for row in rows for p in row)

        def vertex(j, i):
            return start + (j % m)*n + i % n

        nu, nv = n if wrap else n-1, m if cyclic else m-1
        for j in range(nv):
            for i in range(nu):
                corners = ((j, i), (j, i+1), (j+1, i+1), (j+1, i))
                self.faces.append(tuple(vertex(v, u) for v, u in corners))
                self.uvs.append([(u/nu*repeat[0], v/nv*repeat[1]) for v, u in corners])
        if caps and wrap and not cyclic:
            for j, order in ((0, reversed(range(n))), (m-1, range(n))):
                if (caps == "end" and j == 0) or (caps == "start" and j > 0):
                    continue
                ids = list(order)
                self.faces.append(tuple(vertex(j, i) for i in ids))
                self.uvs.append([(.5+.49*cos(TAU*i/n), .5+.49*sin(TAU*i/n)) for i in ids])


groups = {}


def grid(mat, rows, sub=0, shell=0, **opts):
    groups.setdefault((mat, sub, shell), Pattern()).grid(rows, **opts)


def angles(n):
    return [TAU*i/n - PI for i in range(n)]


def oval(cx, cy, z, rx, ry, a):
    return (cx+rx*sin(a), cy-ry*cos(a), z)


def loft(mat, sections, n=24, sub=1, deform=None, **opts):
    rows = []
    for z, cx, cy, rx, ry in sections:
        row = []
        for a in angles(n):
            p = oval(cx, cy, z, rx, ry, a)
            row.append(deform(p, a, z) if deform else p)
        rows.append(row)
    grid(mat, rows, sub, **opts)


def bead(mat, center, size, n=12, rings=8):
    x, y, z = center
    sx, sy, sz = size
    rows = []
    for i in range(rings+1):
        t = lerp(-PI/2+.015, PI/2-.015, i/rings)
        rows.append([oval(x, y, z+sz*sin(t), sx*cos(t), sy*cos(t), a) for a in angles(n)])
    grid(mat, rows)


def cord(mat, points, radius, n=7, loop=False, sub=0):
    """Sweep round or flattened piping in a parallel-transport frame."""
    path = list(map(Vector, points))
    rows, axis = [], None
    for i, p in enumerate(path):
        prev = path[(i-1) % len(path)] if loop or i else p
        nxt = path[(i+1) % len(path)] if loop or i+1 < len(path) else p
        t = (nxt-prev).normalized()
        if axis is None:
            axis = Vector((1, 0, 0)) if abs(t.x) < .85 else Vector((0, 1, 0))
        axis = (axis - t*axis.dot(t)).normalized()
        v = t.cross(axis)
        r = radius[i] if isinstance(radius, list) else radius
        ru, rv = r if isinstance(r, tuple) else (r, r)
        rows.append([p + axis*(ru*cos(a)) + v*(rv*sin(a)) for a in angles(n)])
    grid(mat, rows, sub, cyclic=loop)


def ring(mat, center, size, radius, n=30):
    x, y, z = center
    cord(mat, [oval(x, y, z, *size, a) for a in angles(n)], radius, loop=True)


def palette():
    global skin, lip, shadow, eye, pupil, hair, strand, foil, pewter, hood, binding
    global coral, trouser, web, leather, rubber, nickel, lens, frame
    skin = material("Skin | honey umber", (.48, .245, .151), .48)
    lip = material("Lips | rosewood", (.37, .126, .098), .43)
    shadow = material("Warm occlusion", (.09, .029, .024), .56)
    eye = material("Sclera | ivory", (.75, .68, .59), .26)
    pupil = material("Pupil & lashes", (.008, .005, .006), .22)
    hair = material("Platinum | pearl", (.82, .81, .76), .34, .08)
    u,v=np.meshgrid((np.arange(256)+.5)/256,(np.arange(512)+.5)/512)
    grain=.5+.5*np.cos(TAU*(14*u+.30*np.sin(TAU*v)+.22*np.sin(11*TAU*u)))
    root=np.exp(-(v/.19)**2)
    tone=.74+.14*grain-.21*root+.035*np.cos(3*TAU*u+.4*np.sin(v*TAU))
    color_tile(hair,"Combed platinum",tone[:,:,None]*np.array([1.01,1.0,.96]))
    strand = material("Platinum | ash underlayers", (.45, .45, .44), .39, .07)
    foil = material("Shell | liquid silver", (.64, .69, .74), .24, .82)
    normal_tile(foil, 'foil', .12)
    pewter = material("Shell | seam tape", (.28, .32, .35), .32, .71)
    hood = material("Hood | charcoal laminate", (.013, .016, .019), .65)
    hood.node_tree.nodes.get("Principled BSDF").inputs["Specular IOR Level"].default_value=.24
    binding = material("Piping | graphite", (.017, .019, .021), .42)
    coral = material("Cuff | signal coral", (.83, .065, .041), .42)
    trouser = material("Cargo | woven carbon", (.018, .019, .022), .56)
    normal_tile(trouser, 'weave', .085)
    web = material("Webbing | black twill", (.015, .017, .019), .69)
    leather = material("Leather | oiled black", (.024, .026, .029), .40)
    rubber = material("Outsole | vulcanised rubber", (.012, .013, .015), .72)
    nickel = material("Hardware | gunmetal", (.22, .24, .25), .28, .82)
    lens = material("Optics | ruby tint", (.19, .002, .009), .18, .15, .59)
    frame = material("Eyewear | oxblood acetate", (.077, .009, .014), .24, .32)


# Cross-sections run chin to crown. Positive relief projects toward -Y.
SKULL = [(1.449,.016,.038,-.019),(1.459,.039,.053,-.010),(1.481,.058,.068,-.001),
         (1.511,.072,.080,.002),(1.542,.081,.085,.003),(1.569,.085,.088,.004),
         (1.596,.085,.091,.006),(1.634,.084,.091,.007),(1.662,.074,.080,.009),
         (1.681,.049,.059,.012),(1.692,.012,.019,.012)]


def relief(x, z):
    def g(cx, cz, w, h):
        return exp(-((x-cx)/w)**2-((z-cz)/h)**2)
    ax = abs(x)
    b = .012*g(math.copysign(.047,x),1.537,.024,.022)  # malar eminence
    b -= .006*exp(-((ax-.035)/.022)**2-((z-1.564)/.014)**2)
    b += .010*exp(-((ax-.033)/.026)**2-((z-1.581)/.011)**2)
    b += .015*g(0,1.550,.011,.032) + .021*g(0,1.529,.013,.011)
    b += .013*exp(-((ax-.013)/.0065)**2-((z-1.524)/.0055)**2)
    b += .008*g(0,1.501,.028,.019) + .008*g(0,1.468,.025,.012)
    b += .002*exp(-((ax-.004)/.0026)**2-((z-1.513)/.007)**2)
    b -= .0036*g(0,1.483,.022,.0045)
    b -= .0032*exp(-((ax-.049)/.015)**2-((z-1.508)/.019)**2)
    b += .0024*exp(-((ax-.025)/.012)**2-((z-1.511)/.009)**2)
    return b


def face_y(x, z):
    rx, ry, cy = profile(SKULL, z)
    c = sqrt(max(0, 1-(x/rx)**2))
    return cy-ry*c-relief(x,z)*c**2


def make_face():
    levels = sorted({round(z, 6) for z in [r[0] for r in SKULL] + [1.455+i*.003 for i in range(67)]})
    rows = []
    for z in levels:
        rx, ry, cy = profile(SKULL,z)
        row = []
        for a in angles(80):
            x, y, _ = oval(0,cy,z,rx,ry,a)
            jaw_angle=.015*(1-max(0,cos(a))**2)*exp(-((z-1.469)/.023)**2)
            row.append((x, y-relief(x,z)*max(0,cos(a))**2,z+jaw_angle))
        rows.append(row)
    # Paint subtle anatomical colour variation in the same UV parameterization
    # as the sculpt, including warmth at the cheeks and the brow recess.
    face_mat=skin.copy()
    face_mat.name="Complexion | Vela"
    u,v=np.meshgrid((np.arange(512)+.5)/512,(np.arange(512)+.5)/512)
    zz=np.interp(v,np.linspace(0,1,len(levels)),levels)
    rx=np.interp(zz,[r[0] for r in SKULL],[r[1] for r in SKULL])
    a=(u-.5)*TAU
    xx=abs(rx*np.sin(a))
    front=np.maximum(0,np.cos(a))
    blush=np.exp(-((xx-.051)/.025)**2-((zz-1.537)/.019)**2)*front
    socket=np.exp(-((xx-.035)/.024)**2-((zz-1.566)/.015)**2)*front
    nose=np.exp(-(xx/.015)**2-((zz-1.526)/.014)**2)*front
    fleck=np.random.default_rng(19).normal(0,.0035,zz.shape)
    tint=np.stack((.48+.052*blush-.085*socket+.027*nose+fleck,
                   .245-.030*blush-.059*socket-.012*nose+fleck,
                   .151-.014*blush-.029*socket-.009*nose+fleck),axis=-1)
    color_tile(face_mat,"Complexion",tint)
    grid(face_mat,rows)
    loft(skin, [(1.34,0,.013,.064,.055),(1.39,0,.012,.054,.052),
                (1.432,0,.009,.046,.049),(1.48,0,.007,.046,.048),
                (1.504,0,.012,.054,.052)])
    # Iris, pupil and corneal highlight share the sclera's convex surface.
    # The lid aperture clips the iris at its upper edge in a relaxed gaze.
    arch=np.maximum(0,np.sin(PI*u))**.72
    x=(u-.48)*.031
    z=(-.0044+.010*v)*arch+.0021*(u-.5)-.0008
    rad=np.hypot(x,z)
    phi=np.arctan2(z,x)
    spokes=.5+.5*np.sin(49*phi+3*np.sin(9*phi)+rad*9200)
    rim=np.clip((.0061-rad)/.00045,0,1)
    center=np.clip((.0026-rad)/.0003,0,1)
    glint=np.exp(-((x+.0018)/.00085)**2-((z-.0025)/.00085)**2)
    limbus=np.clip((.006-rad)/.0014,0,1)
    base=np.stack((.70-.14*abs(2*u-1),.63-.21*abs(2*u-1),.56-.18*abs(2*u-1)),axis=-1)
    fiber=(.025+.070*spokes*limbus)[:,:,None]*np.array([1.0,.58,.37])
    rgb=base*(1-rim[:,:,None])+fiber*rim[:,:,None]
    rgb=rgb*(1-center[:,:,None])+.006*center[:,:,None]+glint[:,:,None]*.70
    color_tile(eye,"Brown iris",rgb)
    brow_mat=material("Brows | ash brown",(.083,.058,.047),.62)
    for side in (-1,1):
        x=side*.011
        bead(shadow,(x,face_y(x,1.522)-.0005,1.522),(.0034,.00115,.0014))
        layers=[]
        upper,lower=[],[]
        for j in range(9):
            row=[]
            for i in range(23):
                t=i/22
                x=side*(.018+.031*t)
                mid=1.562+.0021*t
                arch=sin(PI*t)**.72
                z=mid+lerp(-.0044,.0056,j/8)*arch
                y=face_y(x,z)-.0015-.0030*arch*sin(PI*j/8)
                row.append((x,y,z))
            layers.append(row)
            if j==0: lower=row
            if j==8: upper=row
        grid(eye,layers,wrap=False,caps=False)
        for lid,sign in ((upper,1),(lower,-1)):
            bands=[]
            for v in (0,.22,.55,1):
                band=[]
                for i,(x,y,z) in enumerate(lid):
                    arch=sin(PI*i/22)**.72
                    zz=z+sign*v*(.001+.0048*arch)
                    band.append((x,lerp(y-.0006,face_y(x,zz)+.0002,v)-.0013*arch*sin(PI*v),zz))
                bands.append(band)
            grid(skin,bands,wrap=False,caps=False)
        cord(pupil,upper,[.00018+.00055*sin(PI*i/22)**.6 for i in range(23)])
        brow=[]
        for i in range(16):
            t=i/15
            x=side*(.015+.041*t)
            z=1.577+.004*sin(PI*t)-.001*t
            brow.append((x,face_y(x,z)-.001,z))
        cord(brow_mat,brow,[.0005+.0012*sin(PI*i/15)**.6 for i in range(16)])
    for upper in (True, False):
        rows = []
        for j in range(6):
            v=j/5
            row=[]
            for i in range(25):
                u=i/12-1
                x=.028*u
                line=1.4975+.0012*u*u+.00065*cos(2*PI*u)
                arch=max(0,1-u*u)
                height=(.0036+.0036*exp(-((abs(u)-.28)/.24)**2)) if upper else -.007
                z=line+height*arch*v
                y=face_y(x,z)-arch*(.0014+.0037*sin(PI*v))-.0004
                row.append((x,y,z))
            rows.append(row)
        grid(lip,rows if upper else rows[::-1],wrap=False,caps=False)
    mouth=[]
    for i in range(19):
        u=i/9-1
        z=1.4975+.0012*u*u+.00065*cos(2*PI*u)
        mouth.append((.028*u,face_y(.028*u,z)-.0016*(1-u*u)-.0005,z))
    cord(shadow,mouth,[.0002+.00056*sin(PI*i/18) for i in range(19)])


def glasses():
    for s in (-1,1):
        def point(t,r):
            dx=.032*r*cos(t)
            x=s*(.039+dx)
            z=1.562+.004*r*cos(t)+.019*r*sin(t)*(1+.12*r*cos(t))
            y=-.110+.041*(abs(x)/.081)**2+.0025*r*r
            return (x,y,z)
        rows=[[point(t,r) for t in angles(32)] for r in (.015,.35,.68,.97,1)]
        grid(lens,rows if s<0 else rows[::-1],caps="start" if s<0 else "end")
        cord(frame,[point(t,1.035) for t in angles(36)],.0022,loop=True,n=8)
        cord(coral,[point(t,1.06) for t in angles(36)],.00045,loop=True,n=6)
        cord(frame,[(s*.074,-.073,1.566),(s*.082,-.058,1.568),(s*.088,-.020,1.566),
                    (s*.087,.016,1.56),(s*.083,.031,1.546)],.0026,sub=1)
    cord(frame,[(-.008,-.109,1.565),(-.004,-.114,1.571),(0,-.116,1.572),
                (.004,-.114,1.571),(.008,-.109,1.565)],.002,sub=1)


def hair_and_hood():
    # A continuous bob under overlapping combed locks. The front hairline
    # sweeps across the brow while the temple locks drop below the mandible.
    def hairpoint(a,t,lift=0,tip=0):
        a += .46*(1-t) + .105*sin(PI*t)
        front=max(0,cos(a))
        fringe=max(0,min(1,(front-.46)/.19))
        fringe=fringe**2*(3-2*fringe)
        end=1.468+.010*cos(3*a)+fringe*(.123+.011*sin(3*a))
        length=1.701-end+tip
        z=1.701-length*(1-cos(t*PI/2))
        curl=max(0,(1.535-z)/.10)
        # Follow the actual parietal contour. The guide continues above the
        # cranium, then falls straight from the temple to the graduated tips.
        scalp=[(1.44,.089,.093),(1.54,.092,.097),(1.601,.092,.101),
               (1.634,.091,.100),(1.656,.083,.092),(1.674,.071,.080),
               (1.686,.056,.065),(1.696,.033,.039),(1.701,.002,.003)]
        rx,ry=profile(scalp,z)
        return ((rx+lift+.005*curl)*sin(a),.005-(ry+lift+.008*curl)*cos(a)-.018*curl,z)
    samples=angles(54)
    grid(strand,[[hairpoint(a,t) for a in samples] for t in
                 (1,.94,.84,.72,.61,.50,.38,.26,.15,.07,0)],sub=1,caps="end")
    for k,a in enumerate(angles(46)):
        width=TAU/46
        rows=[]
        for t in (.06,.17,.28,.39,.50,.61,.72,.81,.88,.93,.96,.98,.995,1):
            row=[]
            for j in range(6):
                u=j/5
                taper=1-.95*t**10
                phase=a+(.5-u)*width*1.35*taper+.055*t*t*sin(2.1*k)
                tip=(.005+.007*(.5+.5*sin(4*k)))*t**5
                row.append(hairpoint(phase,t,.0018+.0011*sin(PI*u),tip))
            rows.append(row)
        grid(hair,rows,wrap=False,caps=False,shell=.00075)
        for offset in (-.24,.10,.32):
            fiber=[]
            for i in range(13):
                t=.17+.82*i/12
                phase=a+offset*width*(1-.69*t**8)+.055*t*t*sin(2.1*k)
                tip=(.005+.007*(.5+.5*sin(4*k)))*t**5
                fiber.append(hairpoint(phase,t,.00305,tip))
            cord(strand if k%4==0 and offset<0 else hair,fiber,.00030,n=4)

    # Open at the face. Fabric flares around the collar, with bias creases
    # converging at the nape and an uninterrupted folded seam over the crown.
    stations=[(-.074,1.554,.112,.151),(-.067,1.554,.114,.154),
              (-.047,1.554,.119,.158),(-.023,1.554,.123,.163),
              (.002,1.552,.128,.166),(.027,1.549,.133,.166),
              (.051,1.546,.132,.163),(.074,1.544,.125,.155),
              (.094,1.540,.117,.144),(.111,1.536,.105,.130),
              (.125,1.532,.088,.108),(.138,1.528,.067,.080),
              (.146,1.526,.043,.051),(.151,1.525,.019,.023),(.152,1.525,.003,.004)]
    def hoop(st,a):
        y,mid,rx,rz=st
        flare=1-.22*cos(a)
        u=(y+.074)/.226
        lower=(1-cos(a))*.5
        fold=(.002+.010*lower)*sin(8*a+7*u+1.5*sin(2*a-u))
        fold+=.004*lower*cos(12*a-6*u)
        fold*=min(1,rx/.06)
        return ((rx*flare+fold)*sin(a)+.002*sin(2*a)*rx/.12,
                y+(.006*cos(2*a)-.011*cos(a))*rx/.112,
                mid+(rz+fold)*cos(a)+.004*sin(a)*rx/.12)
    rows=[[hoop(st,a) for a in angles(40)] for st in stations]
    grid(hood,rows,sub=1,shell=.0025,caps="end")
    cord(binding,rows[0],.0048,n=9,loop=True)
    for a in (-.48,.48):
        path=[hoop(st,a) for st in stations[:-2]]
        path.extend(hoop(st,math.copysign(PI-abs(a),a)) for st in stations[-3:4:-1])
        cord(binding,path,.0016,sub=1)
    for s in (-1,1):
        cord(binding,[(s*.100,-.072,1.477),(s*.094,-.086,1.441),
                      (s*.086,-.104,1.414),(s*.073,-.110,1.371),
                      (s*.076,-.119,1.343)],.0019,sub=1)
        cord(nickel,[(s*.076,-.119,1.346),(s*.076,-.119,1.333)],.0023)


BODY=[(1.023,.153,.105),(1.030,.157,.108),(1.056,.158,.109),
      (1.109,.149,.105),(1.170,.156,.112),(1.235,.171,.124),
      (1.290,.178,.115),(1.331,.181,.100),(1.354,.173,.089),
      (1.376,.141,.080),(1.397,.094,.070),(1.402,.077,.062)]


def shell_point(a,z):
    rx,ry=profile(BODY,z)
    weight=.45+.55*sin(PI*max(0,min(1,(z-1.023)/.379)))
    f=weight*(.0035*sin(9*a+12*z)+.0032*sin(16*a-18*z)+.0021*cos(10*a+36*z))
    # Diagonal tensile folds radiate from the hem toward each armhole.
    f+=.006*cos(a*7+(z-1.02)*27)*exp(-((z-1.09)/.071)**2)
    f+=.0065*sin(13*a-16*z+sin(3*a))*exp(-((z-1.17)/.14)**2)
    f+=.007*cos(8*a+(z-1.17)*38)*exp(-((z-1.15)/.08)**2)*sin(a)**2
    bust=.011*exp(-((z-1.24)/.055)**2)*max(0,cos(a))**2*sin(2*a)**2
    return (-.012+(rx+f)*sin(a),.009-(ry+f+bust)*cos(a),
            z+.0045*sin(a)-.003*cos(3*a)*exp(-((z-1.028)/.030)**2))


def jacket():
    levels=sorted(set([z for z,*_ in BODY]+[1.037+i*.018 for i in range(20)]))
    grid(foil,[[shell_point(a,z) for a in angles(40)] for z in levels],sub=1,
         caps=False,shell=.0022,repeat=(4,2))
    cord(pewter,[shell_point(a,1.028) for a in angles(48)],.0033,loop=True)
    # Bound stand collar, elevated at the nape and split at center front.
    rows=[]
    for j in range(5):
        t=j/4
        row=[]
        for i in range(37):
            a=lerp(.045,TAU-.045,i/36)
            z=1.378+t*(.042+.012*(1-cos(a))*.5)+.003*sin(a)
            row.append((-.009+(.102-.010*t)*sin(a),.006-(.085-.003*t)*cos(a),z))
        rows.append(row)
    grid(pewter,rows,sub=1,shell=.003,wrap=False,caps=False)
    cord(foil,rows[-1],.0026)
    for s in (-1,1):
        # Front princess seams and a diagonal welt pocket on each side.
        seam=[shell_point(s*lerp(.59,.90,i/16),1.035+i*.018) for i in range(17)]
        cord(pewter,seam,.00135)
        welt=[shell_point(s*(.71+.30*i/9),1.066+.063*i/9) for i in range(10)]
        cord(pewter,welt,.0031)
    yoke=[]
    for v in (0,.04,.30,.65,.96,1):
        row=[]
        for i in range(35):
            a=PI*(.48+1.04*i/34)
            low=1.300-.021*cos(a)**2+.005*sin(2*a)
            x,y,z=shell_point(a,lerp(low,1.384,v))
            gap=.001+.0055*(1-v)**2
            row.append((x+gap*sin(a),y-gap*cos(a),z))
        yoke.append(row)
    grid(foil,yoke,sub=1,shell=.002,wrap=False,caps=False)
    cord(pewter,yoke[0],.0018)
    # A slightly asymmetric overlapping storm placket follows the same folds
    # as the jacket front, with covered snaps, an exposed zip and slider.
    tape=[]
    for z in levels:
        row=[]
        for a in (-.155,-.141,-.028,.052,.062):
            x,y,zz=shell_point(a,z)
            row.append((x,y-.0055,zz))
        tape.append(row)
    grid(foil,tape,sub=1,wrap=False,caps=False,shell=.002)
    zipline=[(row[-1][0],row[-1][1]-.001,row[-1][2]) for row in tape]
    cord(binding,zipline,.0024)
    cord(nickel,[(x-.0006,y-.0015,z) for x,y,z in zipline],.0013)
    for z in (1.043,1.267,1.372):
        x,y,zz=shell_point(-.095,z)
        bead(nickel,(x,y-.0075,zz),(.003,.0018,.003))
    x,y,z=zipline[-2]
    cord(nickel,[(x,y-.003,z),(x+.005,y-.008,z-.009),(x+.003,y-.008,z-.021)],
         (.002,.0013),sub=1)
    for side in (-1,1):
        welt=[]
        for i in range(14):
            t=i/13
            a=side*(.79+.39*t)
            row=[]
            for da in (-.032,-.022,.022,.032):
                x,y,z=shell_point(a+da,1.061+.083*t)
                row.append((x+.0028*sin(a),y-.0032*cos(a),z))
            welt.append(row)
        grid(pewter,welt,wrap=False,caps=False,shell=.0016)
        x,y,z=welt[-1][1]
        cord(binding,[(x,y-.002,z),(x+side*.003,y-.004,z-.009),
                      (x+side*.004,y-.004,z-.014)],.0016)
    loft(skin,[(.947,-.013,.007,.126,.083),(.975,-.014,.008,.128,.081),
               (1.002,-.015,.008,.125,.080),(1.04,-.014,.009,.132,.084),
               (1.063,-.014,.009,.141,.089)])
    bead(shadow,(-.013,-.073,1.007),(.0026,.0014,.0035))


def arm(s):
    # Low shoulder on the unloaded side, elbow behind the wrist in profile.
    sh=-.009 if s==1 else .006
    rows=[(1.001,.211,-.004,.045,.043),(1.010,.212,-.004,.049,.049),
          (1.064,.213,.001,.053,.052),(1.122,.213,.014,.052,.053),
          (1.174,.210,.018,.047,.050),(1.224,.201,.014,.053,.055),
          (1.276,.193,.009,.060,.062),(1.320,.180,.010,.059,.063),
          (1.354,.165,.011,.047,.051),(1.373,.150,.012,.018,.026)]
    def sleeve(a,z,extra=0):
        cx,cy,rx,ry=profile(rows,z)
        t=(z-1.001)/.372
        bunch=max(0,1-t)**.72
        phase=t*TAU*5.4 + 2.9*sin(a+.55*s)+1.1*cos(2*a-t*5)+.9*sin(10*t+.5*s)
        gather=.20+.80*(.5+.5*sin(2*a+12*t+s))**.55
        f=bunch*(gather*(.012*sin(phase)+.004*sin(2*phase+.6))+.004*cos(5*a+13*t))
        f+=.004*sin(5*a-5*t)*sin(PI*t)
        return (-.012+s*cx+(rx+f+extra)*sin(a),cy-(ry+f+extra)*cos(a),
                z+sh+.005*sin(a)*bunch)
    levels=sorted(set([r[0] for r in rows]+[1.003+i*.0074 for i in range(50)]))
    grid(foil,[[sleeve(a,z) for a in angles(22)] for z in levels],sub=1,repeat=(2,2.8))
    cord(pewter,[sleeve(s*1.52,z,.0007) for z in levels[1::2]],.0014)
    band=[]
    for z,r in ((.968,.041),(.971,.047),(.981,.053),(.996,.054),(1.008,.051),(1.013,.045)):
        band.append([(-.012+s*.216+(r+.0038*sin(6*a+z*88))*sin(a),
                      -.005-(r+.002*cos(4*a))*cos(a),z+sh+s*.009*sin(a)+.003*cos(3*a+.6*s)) for a in angles(24)])
    grid(coral,band,sub=1)
    cord(coral,band[1],.0025,loop=True)
    cord(binding,band[-1],.0018,loop=True)
    def limb(data,mat):
        loft(mat,[(z+sh,-.012+s*x,y,rx,ry) for z,x,y,rx,ry in data],n=18)
    limb([(.799,.261,-.044,.021,.025),(.829,.256,-.036,.023,.027),
          (.862,.249,-.028,.025,.029),(.908,.238,-.018,.031,.034),
          (.949,.225,-.011,.038,.039),(.988,.216,-.005,.040,.041)],skin)
    # Hand oriented palm-in. The metacarpal fan lies diagonally in depth.
    origin=Vector((-.012+s*.263,-.046,.820+sh))
    across=Vector((s*.39,.921,0))
    normal=Vector((s*.921,-.39,0))
    def hand(u,v,h):
        return origin+across*u+normal*v+Vector((0,0,h))
    palm=[]
    for z,w,d in ((-.090,.029,.014),(-.084,.038,.019),(-.063,.041,.022),
                  (-.042,.039,.024),(-.022,.030,.021),(-.013,.027,.021)):
        palm.append([hand(w*sin(a),d*cos(a),z) for a in angles(20)])
    grid(leather,palm,sub=1)
    cuff=[]
    for z,w,d in ((-.03,.028,.022),(-.026,.031,.024),(-.009,.030,.023),(-.006,.028,.022)):
        cuff.append([hand(w*sin(a),d*cos(a),z) for a in angles(20)])
    grid(binding,cuff,sub=1)
    for i,(u,length) in enumerate(((-.028,.075),(-.009,.084),(.010,.078),(.028,.063))):
        # Slight MCP abduction and inward flexion at both finger joints.
        w=.0094-.00055*abs(i-1)
        base=-.071+.004*abs(i-1)
        def finger(t):
            return hand(u*(1+.17*t)+.003*t, .006-.028*t*t+.004*sin(PI*t),base-length*t)
        cord(skin,[finger(t) for t in (.20,.35,.50,.64,.80,.92,.98,1)],
             [w*k for k in (1,1,.93,.88,.81,.74,.58,.17)],n=10,sub=1)
        cord(leather,[finger(t) for t in (0,.05,.21,.34,.36)],
             [w*k for k in (.99,1.12,1.11,1.03,1.01)],n=10,sub=1)
    thumb=[hand(u,v,h) for u,v,h in ((-.022,0,-.036),(-.037,-.006,-.045),
           (-.046,-.014,-.058),(-.052,-.021,-.074),(-.051,-.028,-.084),(-.047,-.032,-.087))]
    cord(skin,thumb,[.015,.014,.012,.010,.008,.003],n=10,sub=1)
    cord(leather,thumb[:3],[.017,.016,.014],n=12,sub=1)
    for u in (-.020,0,.020):
        cord(binding,[hand(u*.6,.020,-.033),hand(u,.023,-.051),hand(u,.019,-.070)],.0014)


# Right leg rests a little forward, left hip supports the weight.
LEG=[(.212,.139,.006,.048,.050),(.230,.139,.007,.053,.057),
     (.265,.137,.009,.057,.061),(.312,.134,.014,.061,.065),
     (.370,.132,.014,.065,.069),(.416,.127,.005,.063,.067),
     (.453,.125,-.001,.068,.071),(.481,.123,-.002,.070,.076),
     (.534,.119,.003,.074,.081),(.621,.111,.009,.078,.087),
     (.700,.101,.011,.086,.095),(.766,.092,.010,.089,.100)]


def shift(s,z):
    return (-.018*z*z, (-.033 if s>0 else .012)*(1-.73*z))


def leg_point(s,a,z):
    cx,cy,rx,ry=profile(LEG,z)
    dx,dy=shift(s,z)
    knee=exp(-((z-.421)/.058)**2)
    ankle=exp(-((z-.267)/.044)**2)
    compression=.32+.68*(.5+.5*cos(2*a+z*24+s))
    f=compression*(.009*knee+.007*ankle)*sin(z*119+3.3*sin(a+s*.5)+1.2*cos(3*a+11*z))
    f+=.005*cos(5*a+14*z)*exp(-((z-.67)/.14)**2)
    f+=.0032*cos(7*a+z*11)+.002*cos(4*a-z*19)
    return (dx+s*cx+(rx+f)*sin(a),cy+dy-(ry+f)*cos(a),z)


def waist(a,z):
    rx,ry=profile([(.891,.176,.113),(.912,.169,.113),(.944,.152,.100),
                   (.972,.140,.090),(.986,.138,.089)],z)
    seat=max(0,-cos(a))**2*exp(-((z-.895)/.038)**2)
    rear=.010*seat*(1-exp(-(sin(a)/.14)**2))
    return (-.015+rx*sin(a),.009-(ry+rear)*cos(a),z+.005*sin(a))


def saddle(s,a):
    # Outer arcs continue into the hip. Inner arcs of both legs meet along
    # the same perineal seam, then share edges after sewing the pattern.
    if s*sin(a)>=-1e-8:
        return waist(a,.891)
    return (-.015,.009-.113*cos(a),.891-.099*abs(sin(a))**1.3)


def trousers():
    levels=sorted(set([z for z,*_ in LEG]+[.222+i*.011 for i in range(26)]))
    for s in (-1,1):
        A=angles(24)
        rows=[[leg_point(s,a,z) for a in A] for z in levels]
        upper=[saddle(s,a) for a in A]
        for t in (.40,.76,1):
            rows.append([tuple(lerp(u,v,t) for u,v in zip(leg_point(s,a,.766),p))
                         for a,p in zip(A,upper)])
        grid(trouser,rows,sub=1,caps=False,repeat=(2,4))
        cord(binding,[leg_point(s,s*1.62,z) for z in levels[::2]],.0015)
    grid(trouser,[[waist(a,z) for a in angles(24)] for z in (.891,.912,.941,.967,.984)],
         sub=1,caps=False)
    belt=[[waist(a,z) for a in angles(40)] for z in (.958,.961,.981,.985)]
    for row in belt:
        for i,(x,y,z) in enumerate(row):
            a=angles(40)[i]
            row[i]=(x+.004*sin(a),y-.004*cos(a),z)
    grid(leather,belt,sub=1,shell=.002,caps=False)
    for a in (-2.25,-1.31,-.56,.61,1.37,2.4):
        cord(web,[waist(a,z) for z in (.951,.958,.973,.986)],
             (.006,.007),sub=1)
    def buckle(x,z):
        return (-.015+x,-.090,z)
    cord(nickel,[buckle(x,z) for x,z in ((-.020,.962),(-.023,.965),(-.022,.979),
              (-.019,.982),(.019,.982),(.022,.979),(.021,.965),(.018,.962))],
         .0025,loop=True)
    cord(nickel,[buckle(0,.962),buckle(.002,.974),buckle(.001,.981)],.0018)
    for s in (-1,1):
        # Slash entrances in front and twin welt pockets below the back yoke.
        for back in (False,True):
            rows=[]
            for i in range(15):
                t=i/14
                a=s*(2.12+.70*t if back else .58+.64*t)
                z=.921+.010*t if back else .956-.061*t
                row=[]
                for dz in (-.0036,-.002,.002,.0036):
                    x,y,zz=waist(a,z+dz)
                    row.append((x+.003*sin(a),y-.003*cos(a),zz))
                rows.append(row)
            grid(leather,rows,wrap=False,caps=False,shell=.0015)
            cord(binding,[r[1] for r in rows],.0015)
        pocket(s)
        strap=[]
        for t in (0,.03,.21,.49,.72,.93,1):
            z=.974-.193*t + (.014*t if s>0 else 0)
            cx=-.015+s*(.113+.067*sin(t*PI*.63))
            cy=-.046+.023*t-.024*sin(PI*t)
            strap.append([(cx+s*w,cy+.48*w,z+w*.27) for w in (-.009,-.007,.007,.009)])
        grid(web,strap,sub=1,shell=.0025,wrap=False,caps=False)
        p=Vector(strap[3][1])
        cord(nickel,[p+Vector((s*x,dy,z)) for x,dy,z in
             ((-.004,-.003,-.003),(.017,.006,-.003),(.017,.006,.004),(-.004,-.003,.004))],
             .0015,loop=True)
    fly=[]
    for i in range(12):
        t=i/11
        a=.02+.12*sin(PI*t)
        x,y,z=waist(a,.961-.065*t)
        fly.append((x,y-.0028,z))
    cord(leather,fly,.0020)
    backseam=[]
    for i in range(31):
        a=PI*.57+PI*.86*i/30
        x,y,z=waist(a,.947-.024*max(0,-cos(a))**2)
        backseam.append((x+.002*sin(a),y-.002*cos(a),z))
    cord(binding,backseam,.0018)



def pocket(s):
    # Bellows sewn on a curved thigh. The gusset has thickness on all four edges.
    def p(u,v,offset):
        z=.622+.132*v-.012*u*s
        a=s*(1.43+.63*u)
        x,y,_=leg_point(s,a,z)
        return (x+sin(a)*offset,y-cos(a)*offset,z)
    for flap in (False,True):
        rows=[]
        for v in (0,.045,.18,.76,.955,1):
            row=[]
            for u in (-1,-.93,-.67,0,.67,.93,1):
                vv=.76+.28*v-.065*(1-abs(u))*(1-v) if flap else v
                inset=(.86+.14*sin(PI*v)**.5)
                bulge=.005+.014*(1-u*u)*sin(PI*v)**.4
                row.append(p(u*inset,vv,bulge+(.012 if flap else 0)))
            rows.append(row)
        grid(leather if flap else trouser,rows,sub=1,shell=.003,wrap=False,caps=False)
    for u in (-.63,.63):
        bead(nickel,p(u,.85,.024),(.0026,.0028,.003))


BOOT=[(.021,-.047,.061,.132),(.027,-.048,.063,.134),(.040,-.049,.063,.134),
      (.049,-.048,.060,.129),(.056,-.048,.058,.128),(.069,-.050,.059,.125),
      (.084,-.047,.058,.119),(.099,-.033,.056,.104),(.119,-.012,.053,.082),
      (.142,.001,.048,.065),(.162,.009,.046,.056),(.186,.009,.049,.054),
      (.216,.011,.052,.055),(.242,.012,.053,.056),(.249,.012,.051,.055)]


def boot(s):
    dx,dy=shift(s,.212)
    cx=dx+s*.139
    yaw=s*(.115 if s<0 else .060)
    def world(x,y,z):
        return (cx+x*cos(yaw)-y*sin(yaw),dy+y*cos(yaw)+x*sin(yaw),z)
    def upper(a,z,off=0):
        cy,rx,ry=profile(BOOT,z)
        # Broader ball, narrowed arch, rounded squared-off toebox.
        u,v=sin(a),-cos(a)
        power=.76+.24*min(1,max(0,(z-.084)/.07))
        u=math.copysign(abs(u)**power,u)
        v=math.copysign(abs(v)**power,v)
        w=1+.09*max(0,-v)-.12*exp(-((v-.39)/.27)**2)*max(0,(.16-z)/.13)
        return world((rx*w+off)*u,cy+(ry+off)*v,z)
    for mat,levels in ((rubber,(.021,.024,.028,.038,.045,.049)),
                       (leather,tuple(z for z,*_ in BOOT if z>=.049))):
        grid(mat,[[upper(a,z) for a in angles(32)] for z in levels],sub=1)
    for z,r,mat in ((.041,.0028,binding),(.050,.0023,leather),(.239,.0033,binding)):
        cord(mat,[upper(a,z,.001) for a in angles(36)],r,loop=True)
    # Curved tread islands land on a common plane. Two banks leave a flex channel.
    for i in range(8):
        cy=-.156+i*.030
        for side in (-1,1):
            half=(.020 if i in (0,7) else .025)
            rows=[]
            for z,scale in ((0,.88),(0,.97),(.002,1),(.023,1),(.026,.89)):
                row=[]
                for a in angles(12):
                    xx=math.copysign(abs(sin(a))**.60,sin(a))*half*scale
                    yy=math.copysign(abs(cos(a))**.62,cos(a))*.015*scale
                    row.append(world(side*half*.99+xx,cy-yy+side*.20*xx,z))
                rows.append(row)
            grid(rubber,rows,sub=1)
    # Layered heel counter and toe cap are lasted over the same boot last.
    for heel in (True,False):
        panel=[]
        for v in (0,.05,.32,.74,.96,1):
            row=[]
            for i in range(23):
                t=i/22
                a=PI+(t-.5)*2.65 if heel else (t-.5)*2.58
                hi=(.109+.031*sin(PI*t)) if heel else (.065+.026*sin(PI*t))
                row.append(upper(a,lerp(.053,hi,v),.0015+.0007*sin(PI*v)))
            panel.append(row)
        grid(leather,panel,sub=1,wrap=False,caps=False,shell=.0015)
        cord(binding,panel[-1],.0013)
    for side in (-1,1):
        path=[upper(side*(1.19+.75*t),.105+.107*t,.002) for t in
              (0,.12,.27,.42,.58,.74,.89,1)]
        cord(binding,path,.0018,sub=1)
    # Lace stays follow the change of slope from instep to shaft.
    def stay(side,z,off=.003):
        return upper(side*(.49+.12*(z-.11)/.11),z,off)
    for side in (-1,1):
        cord(binding,[stay(side,z,.001) for z in (.105,.124,.153,.184,.213,.236)],
             .004,sub=1)
    zs=(.110,.125,.142,.161,.182,.204,.225)
    for i,z in enumerate(zs):
        for side in (-1,1):
            center=Vector(stay(side,z,.004))
            ex=Vector((cos(yaw),sin(yaw),0))
            nextp=Vector(stay(side,z+.001,.004))
            ez=(nextp-center).normalized()
            cord(nickel,[center+ex*(.0038*cos(a))+ez*(.0038*sin(a)) for a in angles(12)],
                 .00135,loop=True,n=5)
            if i+1<len(zs):
                z1=zs[i+1]
                cord(web,[stay(side,z,.005),upper(side*.28,lerp(z,z1,.26),.005),
                          upper(0,lerp(z,z1,.5),.006+(i%2)*.0008),
                          upper(-side*.28,lerp(z,z1,.74),.005),stay(-side,z1,.005)],
                     .0021,n=6,sub=1)
    cord(web,[upper(PI,.212,.002),upper(PI,.245,.011),upper(PI,.256,.006),
              upper(PI,.252,-.002),upper(PI,.238,-.003)],(.006,.0025),sub=1)


def assemble():
    """Evaluate tailoring modifiers and bake one mesh with one slot per finish."""
    scene=bpy.context.scene
    joined=bmesh.new()
    slots=[]
    for (mat,sub,thick),pattern in groups.items():
        mesh=bpy.data.meshes.new("Pattern")
        mesh.from_pydata(pattern.vertices,[],pattern.faces)
        uv=mesh.uv_layers.new(name="Tailoring UV")
        uv.uv.foreach_set("vector",np.array([p for face in pattern.uvs for p in face],
                                           dtype=np.float32).ravel())
        bm=bmesh.new()
        bm.from_mesh(mesh)
        if mat==trouser:
            bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=.000001)
        bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
        for f in bm.faces:
            f.smooth=True
        bm.to_mesh(mesh)
        bm.free()
        obj=bpy.data.objects.new("Pattern",mesh)
        scene.collection.objects.link(obj)
        if sub:
            mod=obj.modifiers.new("Tailored Catmull-Clark", 'SUBSURF')
            mod.levels=sub
        if thick:
            mod=obj.modifiers.new("Turned fabric edge", 'SOLIDIFY')
            mod.thickness=thick
            mod.offset=0
        deps=bpy.context.evaluated_depsgraph_get()
        ev=obj.evaluated_get(deps)
        baked=ev.to_mesh(preserve_all_data_layers=True,depsgraph=deps)
        if mat not in slots:
            slots.append(mat)
        baked.polygons.foreach_set("material_index",np.full(len(baked.polygons),slots.index(mat),dtype=np.int32))
        joined.from_mesh(baked)
        ev.to_mesh_clear()
        bpy.data.objects.remove(obj,do_unlink=True)
        bpy.data.meshes.remove(mesh)
    mesh=bpy.data.meshes.new("Vela | tailored surfaces")
    joined.to_mesh(mesh)
    joined.free()
    for mat in slots:
        mesh.materials.append(mat)
    obj=bpy.data.objects.new("Vela",mesh)
    scene.collection.objects.link(obj)
    mesh.calc_loop_triangles()
    # Collapse the least costly edges after evaluating smooth fabric and leather.
    # This preserves local curvature on the face, folds and hems while removing
    # redundant interior quads on flat panels. UV islands stay on face corners.
    budget=73_000
    if len(mesh.loop_triangles)>budget:
        reduce=obj.modifiers.new("WebGL curvature reduction", 'DECIMATE')
        reduce.ratio=budget/len(mesh.loop_triangles)
        reduce.use_collapse_triangulate=True
        bpy.context.view_layer.objects.active=obj
        bpy.ops.object.modifier_apply(modifier=reduce.name)
        mesh.calc_loop_triangles()
    # Level the contact patches after reduction so both soles touch the floor.
    for vertex in mesh.vertices:
        if vertex.co.z<.0003:
            vertex.co.z=0
    scale=HEIGHT/max(vertex.co.z for vertex in mesh.vertices)
    for vertex in mesh.vertices:
        vertex.co*=scale
    mesh.update()
    return len(mesh.loop_triangles)


def export(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    palette()
    make_face()
    glasses()
    hair_and_hood()
    jacket()
    trousers()
    for s in (-1,1):
        arm(s)
        boot(s)
    tris=assemble()
    print(f"Vela evaluated mesh: {tris:,} triangles",flush=True)
    if not 35_000<=tris<=80_000:
        raise ValueError(f"Triangle budget exceeded or underfilled: {tris}")
    path.parent.mkdir(parents=True,exist_ok=True)
    # Validate the exported header before replacing a previous successful build.
    with tempfile.TemporaryDirectory(prefix=".vela-",dir=path.parent) as tmp:
        out=Path(tmp)/"vela.glb"
        result=bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_yup=True,
                                         export_texcoords=True,export_normals=True,export_tangents=True)
        if result!={'FINISHED'}:
            raise RuntimeError(f"glTF export returned {result}")
        data=out.read_bytes()
        if data[:8]!=b'glTF\x02\x00\x00\x00' or int.from_bytes(data[8:12],'little')!=len(data):
            raise ValueError("Invalid GLB header")
        doc=json.loads(data[20:20+int.from_bytes(data[12:16],'little')])
        prims=doc['meshes'][0]['primitives']
        access=doc['accessors']
        positions=[access[p['attributes']['POSITION']] for p in prims]
        bounds=min(p['min'][1] for p in positions),max(p['max'][1] for p in positions)
        count=sum(access[p['indices']]['count']//3 for p in prims)
        if max(abs(bounds[0]),abs(bounds[1]-HEIGHT))>1e-6 or count!=tris:
            raise ValueError(f"Unexpected glTF bounds or triangle count: {bounds}, {count}")
        os.replace(out,path)
    print(f"{path} | {len(data):,} bytes | {count:,} tris | Y {bounds}")


if __name__=="__main__":
    try:
        args=sys.argv[sys.argv.index('--')+1:]
        if len(args)!=1 or Path(args[0]).suffix.lower()!='.glb':
            raise ValueError("Expected -- OUTPUT.glb")
        export(Path(args[0]).expanduser().resolve())
    except Exception:
        # Blender otherwise exits zero on a failed --python invocation.
        import traceback
        traceback.print_exc()
        sys.exit(1)
