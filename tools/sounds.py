"""The sounds of the pieces, built the way the pieces make them.

Nothing is sampled and nothing is downloaded, so nothing here belongs to anybody
else. A thing that is struck rings at its own handful of frequencies, each dying
at its own rate, and what sets it ringing is a contact a fraction of a
millisecond long: hard things touch briefly and sound bright, soft ones touch
for longer and sound dull. Under it is whatever the thing was put down ON -
felt over a table, or the hollow box of a nardi board - and round it is a room.

    py -3.13 tools/sounds.py public/snd
"""
import sys, os, wave, subprocess
import numpy as np

SR = 44100
rng = np.random.default_rng(7)
OUT = sys.argv[1] if len(sys.argv) > 1 else "public/snd"
os.makedirs(OUT, exist_ok=True)


def blank(s):
    return np.zeros(int(SR * s))


def put(dst, src, at, gain=1.):
    i = int(at * SR)
    n = min(len(src), len(dst) - i)
    if n > 0:
        dst[i:i + n] += src[:n] * gain


def band(x, lo, hi, soft=.35):
    f = np.fft.rfftfreq(len(x), 1 / SR) + 1e-9
    m = 1 / (1 + (lo / f) ** (2 / soft)) / (1 + (f / hi) ** (2 / soft))
    return np.fft.irfft(np.fft.rfft(x) * m, len(x))


def conv(a, b):
    n = len(a) + len(b) - 1
    k = 1 << (n - 1).bit_length()
    return np.fft.irfft(np.fft.rfft(a, k) * np.fft.rfft(b, k), k)[:n]


def contact(ms, rough=.25):
    """The push of one hard thing on another: a smooth bump with grit in it."""
    n = max(3, int(SR * ms / 1000))
    w = np.sin(np.linspace(0, np.pi, n)) ** 2
    return w * (1 + rough * rng.standard_normal(n)) / n * 6


def ring(modes, dur, jitter=.02):
    t = np.arange(int(SR * dur)) / SR
    y = np.zeros_like(t)
    for f, tau, a in modes:
        f *= 1 + rng.normal(0, jitter)
        a *= 1 + rng.normal(0, .18)
        y += a * np.sin(2 * np.pi * f * t + rng.uniform(0, .6)) * np.exp(-t / (tau * (1 + rng.normal(0, .1))))
    return y


BONE = [(2650, .0065, .8), (4120, .0052, 1.), (5980, .004, .75), (8350, .003, .5), (11200, .002, .28)]
DIE = [(3900, .0035, .8), (6100, .0030, 1.), (8700, .0024, .7), (12100, .0016, .4)]
DISC = [(1480, .010, .8), (2380, .008, 1.), (3650, .006, .7), (5400, .004, .4), (7600, .0025, .2)]
TABLE = [(128, .030, 1.), (212, .026, .9), (337, .020, .6), (515, .013, .35), (790, .008, .18)]       # under felt
BOX = [(148, .052, .9), (236, .046, 1.), (371, .036, .85), (560, .026, .6), (842, .018, .42), (1290, .011, .25)]   # hollow board


def strike(piece, under, ms, hard=1., low=1., dur=.28):
    e = contact(ms)
    a = conv(ring(piece, dur), e) * hard
    b = conv(ring(under, dur, .03), contact(ms * 5, .1)) * low * 2.4
    n = max(len(a), len(b))
    y = np.zeros(n)
    y[:len(a)] += a
    y[:len(b)] += b
    # the puff of the surfaces themselves
    h = np.exp(-np.arange(n) / SR / .004) * rng.standard_normal(n) * .035 * hard
    return y + band(h, 900, 7000)


def room(y, wet=.16, size=.22, tail=.25):
    n = int(SR * size)
    t = np.arange(n) / SR
    ir = rng.standard_normal(n) * np.exp(-t / (size / 5.5))
    ir[:int(SR * .004)] = 0
    ir = band(ir, 220, 4200)
    for d, g in ((.007, .5), (.0113, .4), (.0171, .3), (.0263, .22)):
        ir[int(d * SR)] += g * 3
    ir /= np.sqrt((ir ** 2).sum())
    x = np.concatenate([y, blank(tail)])
    return x + conv(x, ir)[:len(x)] * wet


def save(name, y, peak=.8, wet=.16, size=.22, tail=.2):
    y = room(y, wet, size, tail)
    y = band(y, 45, 15000)
    y = y / (np.abs(y).max() + 1e-9) * peak
    y = np.tanh(y * 1.1) / np.tanh(1.1)
    # cut the silence after it
    e = np.where(np.abs(y) > 10 ** (-58 / 20))[0]
    y = y[:min(len(y), (e[-1] if len(e) else 0) + 400)]
    k = min(400, len(y))
    y[-k:] *= np.linspace(1, 0, k)
    with wave.open(os.path.join(OUT, name + ".wav"), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(y, -1, 1) * 32767).astype("<i2").tobytes())


def pluck(f, dur, bright=.5, g=1.):
    """A string: a plucked loop that loses its top as it rings (a panduri's three)."""
    n = int(SR * dur)
    p = SR / f
    k = int(p)
    buf = band(np.concatenate([rng.uniform(-1, 1, k), np.zeros(max(0, 2048 - k))]), 60, 2500 + 6000 * bright)[:k]
    pos = max(1, int(k * .17))
    buf = buf - np.roll(buf, pos)
    y = np.zeros(n)
    fr = p - k
    prev = 0.
    loss = .9968 if f < 500 else .9945
    line = buf.copy()
    for i in range(n):
        j = i % k
        v = line[j]
        y[i] = v
        nx = line[(j + 1) % k]
        line[j] = loss * ((1 - .42) * v + .42 * ((1 - fr) * nx + fr * v))
    body = conv(y, ring([(196, .03, .5), (310, .022, .4), (590, .012, .25)], .1) / 40)[:n]
    return (y + body) * g * np.minimum(1, np.arange(n) / 60)


def bell(f, dur, g=1.):
    t = np.arange(int(SR * dur)) / SR
    y = sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / (dur * d)) for r, a, d in
            ((1, 1, .30), (2.0, .45, .20), (2.76, .30, .13), (5.40, .16, .06), (8.93, .07, .03)))
    return y * g * np.minimum(1, t / .002)


# ------------------------------------------------ dominoes
for i in range(4):
    y = blank(.34)                      # one edge meets the cloth, then the face slaps flat
    put(y, strike(BONE, TABLE, .28, .5, .35), .0, .55)
    put(y, strike(BONE, TABLE, .22, 1.1, 1.), rng.uniform(.011, .020), 1.)
    put(y, strike(BONE, TABLE, .2, .5, .2), rng.uniform(.034, .046), .22)
    save(f"place{i}", y, .86)
for i in range(3):                      # taken off the pile: it slides, then clears its neighbours
    y = blank(.4)
    n = int(SR * .13)
    s = band(rng.standard_normal(n), 700, 5200) * np.sin(np.linspace(0, np.pi, n)) ** 1.5
    s *= 1 + .5 * np.sin(np.cumsum(rng.uniform(.01, .05, n)))
    put(y, s, 0, .05)
    for at, v in ((.012, .35), (.10, .8), (.128, .4)):
        put(y, strike(BONE, TABLE, .24, .8, .15), at + rng.uniform(0, .008), v)
    save(f"draw{i}", y, .6)
y = blank(1.5)                          # the wash: face-down tiles stirred round on the table
for t in np.sort(rng.uniform(0, 1.35, 62)):
    v = np.sin(np.pi * min(1, t / 1.4)) ** .6 * rng.uniform(.12, .8)
    put(y, strike(BONE, TABLE, rng.uniform(.2, .4), .8, .25, .12), t, v)
n = int(SR * 1.4)
put(y, band(rng.standard_normal(n), 500, 3800) * np.sin(np.linspace(0, np.pi, n)) * (1 + .6 * np.sin(np.linspace(0, 40, n))), 0, .03)
save("wash", y, .62)

# ------------------------------------------------ checkers, on a hollow case
for i in range(4):
    y = blank(.4)
    put(y, strike(DISC, BOX, .34, .7, .5), 0, .5)
    put(y, strike(DISC, BOX, .28, 1., 1.), rng.uniform(.013, .024), 1.)
    save(f"checker{i}", y, .84, .2)
for i in range(3):
    save(f"lay{i}", strike(DISC, BOX, .42, .6, .55), .5, .2)
y = blank(.5)                           # one man knocked off by another
put(y, strike(DISC, DISC, .16, 1.2, .5), 0, 1.)
put(y, strike(DISC, BOX, .3, 1., 1.), .07, .9)
put(y, strike(DISC, BOX, .3, .6, .5), .15, .4)
save("take", y, .88, .2)

# ------------------------------------------------ dice
y = blank(.95)                          # two cubes in a closed hand
t = 0
while t < .82:
    put(y, strike(DIE, DIE, rng.uniform(.12, .22), 1., .12, .08), t, rng.uniform(.25, .9))
    t += rng.uniform(.012, .055)
save("diceShake", band(y, 500, 9000), .5, .1)
for i in range(3):                      # out across the board: bounces that crowd together as they die
    y = blank(.75)
    for die in range(2):
        t, gap, v = die * rng.uniform(.02, .05), rng.uniform(.085, .12), 1.
        while v > .07:
            put(y, strike(DIE, BOX, .2, 1., .8), t, v)
            t += gap
            gap *= rng.uniform(.62, .78)
            v *= rng.uniform(.55, .72)
    save(f"diceLand{i}", y, .86, .22)

# ------------------------------------------------ cards
for i in range(4):                      # a card thrown: air under it, then paper meeting cloth
    y = blank(.3)
    n = int(SR * .085)
    x = np.linspace(0, 1, n)
    put(y, band(rng.standard_normal(n), 1800, 9500) * x ** 1.6 * (1 - x) ** .35, 0, .30)
    n = int(SR * .05)
    put(y, band(rng.standard_normal(n), 350, 3000) * np.exp(-np.arange(n) / SR / .007), .078, .85)
    put(y, conv(ring(TABLE, .1), contact(2.4))[:4000], .078, .55)
    save(f"card{i}", y, .62, .12)
for i in range(3):
    y = blank(.16)
    n = int(SR * .06)
    x = np.linspace(0, 1, n)
    put(y, band(rng.standard_normal(n), 2400, 10500) * np.sin(np.pi * x) ** 1.4, 0, .4)
    n = int(SR * .012)
    put(y, band(rng.standard_normal(n), 1500, 7000) * np.exp(-np.arange(n) / SR / .002), .05, .7)
    save(f"deal{i}", y, .42, .1)
y = blank(1.25)                         # a riffle: forty edges let go one after another, then the bridge
t = .02
for k in range(44):
    n = int(SR * .009)
    put(y, band(rng.standard_normal(n), 1300, 7800) * np.exp(-np.arange(n) / SR / .0016), t, rng.uniform(.35, .9))
    t += .0165 - .006 * np.sin(np.pi * k / 44) + rng.uniform(-.002, .002)
n = int(SR * .26)
x = np.linspace(0, 1, n)
put(y, band(rng.standard_normal(n), 900, 6500) * np.sin(np.pi * x) ** 1.2 * (1 + .7 * np.sin(2 * np.pi * 70 * x ** .8)), t + .03, .28)
put(y, conv(ring(TABLE, .12), contact(1.6)), t + .31, .8)
save("shuffle", y, .55, .12)

# ------------------------------------------------ the case
y = blank(2.35)
put(y, strike([(2900, .012, 1), (4700, .009, .8), (7100, .005, .5)], BOX, .15, .9, .35), .02, .55)      # the catch
put(y, strike([(2500, .010, 1), (5200, .008, .8)], BOX, .15, .7, .3), .075, .4)
n = int(SR * 1.15)                      # the hinge: it sticks and slips, faster as the lid falls
rate = 34 + 46 * np.linspace(0, 1, n) ** 1.7 + 7 * np.sin(np.linspace(0, 9, n))
ph = np.cumsum(rate / SR) + np.cumsum(rng.normal(0, .0022, n))
pulses = np.diff(np.floor(ph), prepend=0) > 0
cr = np.zeros(n)
cr[pulses] = rng.uniform(.4, 1., pulses.sum())
cr = conv(cr, ring([(620, .006, .8), (980, .005, 1.), (1540, .004, .7), (2350, .003, .4)], .05))[:n]
put(y, cr * np.sin(np.linspace(0, np.pi, n)) ** .7, .22, .11)
for at, v in ((1.60, 1.), (1.69, .42), (1.745, .18)):      # and the leaf comes down
    put(y, strike([(690, .02, .8), (1130, .014, .7), (1900, .008, .4)], [(74, .09, 1.), (118, .08, 1.), (187, .06, .8), (296, .04, .5), (452, .03, .3)], .9, .6, 1.6, .5), at, v)
save("boardOpen", y, .9, .24, .34, .35)

# ------------------------------------------------ things that are said rather than done
y = blank(.9); put(y, bell(1318.5, .8), 0, .8); put(y, bell(1760, .75), .085, .7)
save("score", y, .42, .2, .35, .3)
save("turn", strike([(980, .045, 1.), (2640, .014, .35), (4900, .006, .12)], BOX, .5, 1.2, .12, .4), .42, .22, .3)      # a wood block
save("tap", strike([(1700, .006, .7), (2900, .004, 1.), (4700, .003, .4)], TABLE, .3, .7, .25, .1), .30, .06)
save("tick", strike([(3100, .004, 1.), (5200, .003, .6)], BOX, .2, .9, .15, .1), .36, .1)
y = blank(.4); put(y, strike([(720, .05, 1.), (1930, .016, .4)], BOX, .6, 1., .3), 0); put(y, strike([(720, .05, 1.), (1930, .016, .4)], BOX, .6, 1., .3), .13)
save("warn", y, .55, .2)
y = blank(1.3); put(y, bell(2093, .9), 0, .5); put(y, bell(2637, .9), .07, .45)
save("diceDouble", y, .34, .25, .4, .3)


def strum(notes, at, y, g=1., br=.55, gap=.022, dur=1.9):
    for k, f in enumerate(notes):
        put(y, pluck(f, dur, br, g), at + k * gap)


y = blank(1.5); strum((293.7, 440), 0, y, .8, dur=1.2); strum((329.6, 493.9, 587.3), .19, y, 1., dur=1.3)
save("handWin", y, .6, .22, .4, .3)
y = blank(1.5); strum((293.7, 440), 0, y, .8, .3, dur=1.2); strum((220, 329.6), .22, y, .9, .2, dur=1.3)
save("handLose", y, .5, .22, .4, .3)
y = blank(3.6)                          # a phrase on three strings, up to an open chord
for at, f in ((0, 440), (.13, 493.9), (.26, 587.3), (.39, 659.3), (.52, 587.3), (.65, 740), (.78, 880)):
    put(y, pluck(f, 1.1, .7), at, .8)
strum((293.7, 440, 587.3), 0, y, .5); strum((392, 493.9, 587.3), .52, y, .5)
strum((293.7, 440, 587.3, 740, 880), 1.02, y, .8, .65, .03, 2.5); put(y, bell(1760, 1.6), 1.1, .15)
save("win", y, .72, .26, .55, .5)
y = blank(3.)
for at, f in ((0, 440), (.24, 392), (.48, 349.2)):
    put(y, pluck(f, 1.2, .25), at, .8)
strum((146.8, 220, 293.7, 349.2), .8, y, .8, .2, .05, 2.1)
save("lose", y, .58, .28, .55, .5)
y = blank(1.1)
put(y, strike([(74, .22, 1.), (51, .3, 1.)], [(38, .3, 1.), (96, .12, .6)], 3., 1., 1., .9), 0)
n = int(SR * .5); put(y, band(rng.standard_normal(n), 60, 900) * np.exp(-np.arange(n) / SR / .09), 0, .35)
save("boom", y, .7, .3, .5, .3)

y = blank(.9)                           # a tile gives way: the snap, splinters after it, two halves coming to rest
put(y, strike(BONE, TABLE, .12, 1.6, .9), 0, 1.)
put(y, strike([(1250, .012, 1.), (1980, .009, .9), (3300, .005, .6)], TABLE, .10, 1.4, .3), .004, .9)
for k in range(9):
    put(y, strike(DIE, TABLE, .14, .7, .1, .1), .02 + .05 * rng.random() + .012 * k, .34 * .82 ** k)
put(y, strike(BONE, TABLE, .3, .8, 1.), .21, .5)
put(y, strike(BONE, TABLE, .34, .6, .8), .30, .3)
save("crack", y, .8, .24, .34, .3)
y = blank(.75)                          # a card torn across: fibres letting go, faster and faster, then the two pieces dropped
n = int(SR * .34)
x = np.linspace(0, 1, n)
g = np.zeros(n)
g[rng.random(n) < .012 + .05 * x ** 1.5] = 1
g = conv(g * rng.uniform(.3, 1., n), np.exp(-np.arange(300) / 45) * rng.standard_normal(300))[:n]
put(y, band(g + rng.standard_normal(n) * .35, 1100, 9000) * np.sin(np.pi * x ** .75) ** .6, 0, .5)
for at, v in ((.40, .5), (.49, .35)):
    k = int(SR * .045)
    put(y, band(rng.standard_normal(k), 400, 3200) * np.exp(-np.arange(k) / SR / .008), at, v)
save("tear", y, .7, .14, .22, .2)

# the long ones travel as mp3; a knock stays a wav, because an mp3 has a few
# hundredths of silence in front of it and a knock that is late is a bug
LONG = "wash boardOpen shuffle score diceDouble boom handWin handLose win lose".split()
for n in LONG:
    f = os.path.join(OUT, n)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", f + ".wav", "-b:a", "96k", f + ".mp3"], check=True)
    os.remove(f + ".wav")
tot = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
print(len(os.listdir(OUT)), "files", tot // 1024, "KB")
