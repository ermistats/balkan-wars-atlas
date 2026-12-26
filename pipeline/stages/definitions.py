"""Historical control zones for every stage of the main map.
Waypoints are place keys (town symbols on the print) or ll(lon, lat).
All painting is restricted with frm= so that only the intended previous controller is replaced."""

from engine import LAND, REG, RUSSIA_BOX, L, P, State, circle, corridor, island, line, ll
from shapely.geometry import Polygon

O, GR, SR, BG, MN, RO, AL, NZ = (
    'ottoman_empire',
    'greece',
    'serbia',
    'bulgaria',
    'montenegro',
    'romania',
    'albania',
    'neutral_zone',
)

# ------------------------------------------------------------------ reusable zones
FAR_N = 44.6


def z_athos():
    return P(ll(23.93, 40.52), ll(24.6, 40.45), ll(24.6, 39.9), ll(23.90, 40.05), smooth=0)


def z_constantinople():
    # east of the Çatalca lines (Lake Terkos/Durusu - Çatalca - Büyükçekmece)
    return P(
        ll(28.55, 41.75), ll(28.60, 41.34), 'catalca', ll(28.55, 41.02), ll(28.6, 40.80), ll(30.5, 40.8), ll(30.5, 41.8), smooth=0
    )


def catalca_line():
    return line(ll(28.62, 41.36), ll(28.56, 41.24), 'catalca', ll(28.52, 41.06), ll(28.55, 41.00))


def z_gallipoli():
    # south-west of the Bulair lines
    return P(ll(26.62, 40.62), ll(26.90, 40.50), ll(27.0, 40.30), ll(26.4, 39.9), ll(25.9, 40.1), smooth=0)


def bulair_line():
    return line(ll(26.66, 40.60), ll(26.76, 40.53), ll(26.88, 40.49), smooth=1)


def enos_midia():
    return line(ll(26.04, 40.70), ll(28.10, 41.63), smooth=0)


def z_east_of_enos_midia():
    return P(
        ll(26.04, 40.70), ll(28.10, 41.63), ll(28.6, 41.8), ll(30, 41.5), ll(30, 40), ll(26.0, 40.0), ll(25.9, 40.6), smooth=0
    )


def z_n_epirus():
    # Greek-occupied Epirus/Korytsa 1913 (northern limit of the Greek occupation, approximate)
    return P(
        ll(19.30, 40.30),
        ll(19.60, 40.22),
        ll(19.85, 40.27),
        ll(20.02, 40.35),
        ll(20.25, 40.40),
        ll(20.45, 40.56),
        ll(20.58, 40.75),
        ll(20.62, 40.85),
        ll(21.03, 40.88),
        ll(21.3, 40.4),
        ll(21.2, 39.3),
        ll(20.2, 39.2),
        ll(19.6, 39.6),
    )


def z_adrianople_pocket():
    return circle('edirne', 190)


def z_shkoder_pocket():
    # fortress, Tarabosh and Bardanjolt
    return circle('shkoder', 150).union(circle(ll(19.44, 42.05), 90))


# ---- Macedonia / Thrace partition lines (1913)
def z_bg_zone_1913():
    """Bulgarian-held zone in Macedonia, winter 1912 - June 1913: east of Vardar south of the Bregalnica
    confluence, the Bregalnica basin around Štip-Kočani, Strumica, Doiran, Kilkis-Lachanas, the Struma and
    eastern Macedonia (Serres, Drama, Kavala)."""
    return P(
        ll(22.62, 42.15),
        ll(22.30, 42.00),
        ll(22.25, 41.88),
        ll(22.10, 41.80),
        ll(22.05, 41.65),
        ll(22.00, 41.50),
        ll(22.12, 41.42),
        ll(22.35, 41.32),
        ll(22.50, 41.22),
        ll(22.62, 41.12),
        ll(22.78, 41.03),
        ll(22.90, 40.92),
        ll(23.05, 40.90),
        ll(23.25, 40.92),
        ll(23.45, 40.92),
        ll(23.62, 40.90),
        ll(23.75, 40.80),
        ll(23.85, 40.72),
        ll(24.5, 40.6),
        ll(25.5, 40.6),
        ll(25.5, 42.2),
        ll(23.0, 42.6),
        smooth=1,
    )


def gr_bg_contact_1913():
    return line(
        ll(22.50, 41.22),
        ll(22.62, 41.12),
        ll(22.78, 41.03),
        ll(22.90, 40.92),
        ll(23.05, 40.90),
        ll(23.25, 40.92),
        ll(23.45, 40.92),
        ll(23.62, 40.90),
        ll(23.75, 40.80),
        ll(23.82, 40.74),
    )


def sr_bg_contact_1913():
    return line(
        ll(22.62, 42.15),
        ll(22.30, 42.00),
        ll(22.25, 41.88),
        ll(22.10, 41.80),
        ll(22.05, 41.65),
        ll(22.00, 41.50),
        ll(22.12, 41.42),
        ll(22.35, 41.32),
        ll(22.50, 41.22),
    )


# ---- 1913 treaty borders (approximate, lon/lat on the modern ground)
def gr_sr_border():
    return line(
        ll(21.03, 40.86),
        ll(21.25, 40.88),
        ll(21.45, 40.92),
        ll(21.65, 40.95),
        ll(21.82, 40.98),
        ll(22.05, 41.10),
        ll(22.25, 41.14),
        ll(22.52, 41.12),
        ll(22.70, 41.16),
        ll(22.80, 41.25),
        ll(22.90, 41.31),
    )


def gr_bg_border():
    return line(
        ll(22.90, 41.31),
        ll(23.05, 41.37),
        ll(23.20, 41.38),
        ll(23.36, 41.39),
        ll(23.55, 41.40),
        ll(23.72, 41.42),
        ll(23.88, 41.44),
        ll(24.02, 41.39),
        ll(24.20, 41.35),
        ll(24.40, 41.31),
        ll(24.55, 41.25),
        ll(24.68, 41.19),
        ll(24.76, 41.08),
        ll(24.79, 40.97),
        ll(24.78, 40.84),
    )


def sr_bg_border():
    return line(
        ll(22.52, 42.15),
        ll(22.66, 42.05),
        ll(22.85, 41.95),
        ll(22.98, 41.82),
        ll(23.00, 41.68),
        ll(22.90, 41.58),
        ll(22.72, 41.56),
        ll(22.55, 41.50),
        ll(22.50, 41.40),
        ll(22.60, 41.32),
        ll(22.75, 41.29),
        ll(22.90, 41.31),
    )


def ro_bg_border():
    return line(
        ll(26.50, 44.07),
        ll(26.62, 43.92),
        ll(26.90, 43.80),
        ll(27.20, 43.72),
        ll(27.45, 43.62),
        ll(27.70, 43.48),
        ll(27.95, 43.38),
        ll(28.08, 43.34),
        smooth=1,
    )


def bg_ot_1913():
    # Treaty of Constantinople: Maritsa from its mouth to Mandra, west of Dimotika, Ortakeui to Bulgaria,
    # Lefke, Mustafa Pasha to Bulgaria, then to the Black Sea at Sveti Stefan (Rezovo)
    return line(
        ll(26.03, 40.73),
        ll(26.16, 40.90),
        ll(26.28, 41.10),
        ll(26.35, 41.25),
        ll(26.25, 41.33),
        ll(26.22, 41.45),
        ll(26.30, 41.58),
        ll(26.35, 41.70),
        ll(26.38, 41.80),
        ll(26.55, 41.92),
        ll(26.80, 42.02),
        ll(27.05, 42.07),
        ll(27.30, 42.02),
        ll(27.50, 41.93),
        ll(27.75, 41.93),
        ll(28.02, 41.98),
    )


def z_ottoman_after_constantinople():
    pts = bg_ot_1913()
    return Polygon(pts + L(ll(28.5, 41.9), ll(30, 41.5), ll(30, 40), ll(26.0, 40.0), ll(25.95, 40.6))).buffer(0)


def mn_sr_border():
    return line(
        ll(19.38, 43.55),
        ll(19.55, 43.32),
        ll(19.78, 43.15),
        ll(20.05, 43.02),
        ll(20.28, 42.92),
        ll(20.45, 42.80),
        ll(20.58, 42.62),
        ll(20.55, 42.42),
        ll(20.52, 42.28),
    )


def albania_ne_border():
    # London conference (spring 1913) northern and eastern frontier of Albania, approximate
    return line(
        ll(19.37, 41.86),
        ll(19.40, 42.05),
        ll(19.30, 42.20),
        ll(19.40, 42.35),
        ll(19.62, 42.52),
        ll(19.80, 42.50),
        ll(20.05, 42.55),
        ll(20.20, 42.40),
        ll(20.52, 42.28),
        ll(20.60, 42.05),
        ll(20.48, 41.80),
        ll(20.45, 41.55),
        ll(20.55, 41.25),
        ll(20.62, 41.05),
        ll(20.75, 40.90),
        ll(21.03, 40.86),
    )


def albania_s_border():
    return line(
        ll(21.03, 40.86),
        ll(20.95, 40.62),
        ll(20.80, 40.42),
        ll(20.67, 40.18),
        ll(20.45, 39.98),
        ll(20.30, 39.80),
        ll(20.15, 39.66),
        ll(20.02, 39.66),
    )


def z_albania_1913():
    ne = albania_ne_border()
    s = albania_s_border()
    pts = ne + s[1:] + L(ll(19.6, 39.5), ll(19.0, 40.0), ll(19.0, 41.9))
    return Polygon(pts).buffer(0)


def z_pirin_bg():
    """Bulgaria's gains in Macedonia at Bucharest: north of the Greek line, east of the Serbian line."""
    a = sr_bg_border()
    b = gr_bg_border()
    pts = a + b[1:] + L(ll(25.0, 40.8), ll(25.0, 42.4), ll(22.4, 42.4))
    return Polygon(pts).buffer(0)


# ------------------------------------------------------------------ stages
STAGES = []


def stage(**kw):
    STAGES.append(kw)
    return kw


def build():
    st = State()
    reg = {k: v for k, v in REG.items()}
    rus = reg['austria_hungary'].intersection(RUSSIA_BOX)
    reg['austria_hungary'] = reg['austria_hungary'].difference(RUSSIA_BOX)
    reg['russia'] = rus
    base_lab = {
        'ottoman_empire': (
            'Ottoman Empire',
            'European provinces: vilayets of Kosovo, Monastir, Salonica, Yanya, Scutari, Adrianople and Constantinople',
        ),
        'greece': ('Kingdom of Greece (1881 frontier)', 'Thessaly and Arta annexed 1881'),
        'bulgaria': ('Kingdom of Bulgaria (with Eastern Rumelia)', 'Eastern Rumelia united 1885; independence 1908'),
        'serbia': ('Kingdom of Serbia', '1878 frontier'),
        'montenegro': ('Kingdom of Montenegro', '1878-1880 frontier'),
        'romania': ('Kingdom of Romania', 'with Northern Dobruja since 1878'),
        'austria_hungary': ('Austria-Hungary', 'incl. Bosnia-Herzegovina (annexed 1908)'),
        'russia': ('Russian Empire (Bessarabia)', 'untinted on the print'),
    }
    done = Polygon()
    for c in ['greece', 'bulgaria', 'serbia', 'montenegro', 'romania', 'russia', 'austria_hungary', 'ottoman_empire']:
        g = reg[c].buffer(7).intersection(LAND).difference(done)
        done = done.union(g)
        en, el, note = base_lab[c]
        st.pieces.append(dict(geom=g, ctrl=c, en=en, el=el, note=note, conf=0.8))
    rest = LAND.difference(done)
    if rest.area > 0:
        # leftover slivers go to the Ottoman piece (largest neighbour in most cases)
        for p in st.pieces:
            if p['ctrl'] == O:
                p['geom'] = p['geom'].union(rest.intersection(p['geom'].buffer(40)))
                break
    stage(
        id='s00_prewar_1912',
        state=st.copy(),
        war_pairs=[],
        sieges=[],
        lines=[],
        labels=[('Ottoman Europe', ll(21.3, 41.6))],
        extra_fronts=[],
    )

    # ================================================================= s01: ~13 Oct 1912 OS
    # Greece: Elassona, Sarantaporo, Servia, Kozani, Deskati, Petra; Epirus: Filippiada
    st.paint(
        P(
            ll(22.75, 39.80),
            ll(22.58, 40.10),
            'petra_pass',
            ll(22.18, 40.26),
            ll(21.85, 40.37),
            ll(21.60, 40.33),
            ll(21.45, 40.05),
            ll(21.40, 39.70),
            ll(22.70, 39.65),
        ),
        GR,
        'Greek-occupied (Army of Thessaly)',
        'Elassona 6 Oct, Sarantaporo 9-10 Oct, Servia 10 Oct, Kozani 12 Oct 1912 OS',
        0.7,
        frm=O,
    )
    st.paint(
        P(ll(20.82, 39.05), ll(20.80, 39.22), ll(20.92, 39.27), ll(21.05, 39.20), ll(21.05, 39.05)),
        GR,
        'Greek-occupied (Army of Epirus)',
        'Philippiada 12 Oct 1912 OS',
        0.55,
        frm=O,
    )
    for isl in [ll(25.25, 39.90)]:  # Lemnos (Tenedos is not drawn as land on the print)
        st.paint(island(isl), GR, 'Greek-occupied island', 'Lemnos and Tenedos taken by the fleet, 7-11 Oct 1912 OS', 0.75, frm=O)
    # Serbia: Kosovo north, eastern Sanjak, Kumanovo-Skopje-Štip
    st.paint(
        P(
            ll(19.70, 43.55),
            ll(19.85, 43.38),
            ll(20.00, 43.15),
            ll(20.25, 42.95),
            ll(20.50, 42.85),
            ll(20.70, 42.55),
            ll(20.95, 42.35),
            ll(21.05, 42.15),
            ll(21.30, 42.05),
            ll(21.35, 41.93),
            ll(21.60, 41.88),
            ll(21.90, 41.80),
            ll(22.15, 41.68),
            ll(22.33, 41.78),
            ll(22.40, 42.00),
            ll(22.55, 42.18),
            ll(22.8, 42.5),
            ll(21.5, 43.4),
            ll(20.3, 43.7),
        ),
        SR,
        'Serbian-occupied',
        'Novi Pazar and Pristina 9-10 Oct, Kumanovo 10-11 Oct, Skopje 13 Oct 1912 OS',
        0.65,
        frm=O,
    )
    # Montenegro: Bijelo Polje, Berane, Rožaje, Plav, Gusinje; Tuzi and the approaches to Shkodër
    st.paint(
        P(
            ll(19.55, 43.25),
            ll(19.80, 43.30),
            ll(20.05, 43.05),
            ll(20.25, 42.88),
            ll(20.10, 42.70),
            ll(19.98, 42.52),
            ll(19.78, 42.47),
            ll(19.62, 42.62),
        ),
        MN,
        'Montenegrin-occupied (Eastern Detachment)',
        'Bijelo Polje 30 Sep, Berane 3 Oct, Plav-Gusinje 6-7 Oct 1912 OS',
        0.6,
        frm=O,
    )
    st.paint(
        P(ll(19.25, 42.52), ll(19.65, 42.48), ll(19.72, 42.22), ll(19.56, 42.11), ll(19.40, 42.14), ll(19.28, 42.30)),
        MN,
        'Montenegrin-occupied (Zeta Detachment)',
        'Tuzi 2 Oct 1912 OS; advance on Shkodër',
        0.55,
        frm=O,
    )
    # Bulgaria: upper Struma (7th Rila division), Rhodopes, northern Thrace
    st.paint(
        P(
            ll(22.70, 42.25),
            ll(22.95, 41.95),
            ll(23.15, 41.78),
            ll(23.45, 41.76),
            ll(23.70, 41.70),
            ll(23.95, 41.72),
            ll(24.25, 41.95),
            ll(23.8, 42.4),
            ll(23.0, 42.5),
        ),
        BG,
        'Bulgarian-occupied (7th Rila Division)',
        'Gorna Dzhumaya taken in the first week, advance down the Struma',
        0.5,
        frm=O,
    )
    st.paint(
        P(
            ll(24.20, 41.90),
            ll(24.55, 41.55),
            ll(25.00, 41.52),
            ll(25.45, 41.45),
            ll(25.70, 41.55),
            ll(25.95, 41.75),
            ll(25.6, 42.1),
        ),
        BG,
        'Bulgarian-occupied (Rhodope and Haskovo detachments)',
        'Kardzhali 8 Oct 1912 OS; northern Rhodopes',
        0.5,
        frm=O,
    )
    st.paint(
        P(
            ll(25.80, 42.00),
            ll(26.15, 41.73),
            ll(26.45, 41.60),
            ll(26.75, 41.55),
            ll(27.10, 41.50),
            ll(27.35, 41.52),
            ll(27.60, 41.62),
            ll(27.95, 41.78),
            ll(28.3, 42.1),
            ll(27.5, 42.4),
            ll(26.2, 42.3),
        ),
        BG,
        'Bulgarian-occupied (1st, 2nd and 3rd Armies)',
        'Mustafa Pasha 5 Oct, Kirk Kilisse 10-11 Oct 1912 OS',
        0.55,
        frm=O,
    )
    st.paint(z_adrianople_pocket(), O, 'Adrianople fortress (Ottoman)', 'being invested by the Bulgarian 2nd Army', 0.7, frm=BG)
    stage(
        id='s01_first_week',
        state=st.copy(),
        war_pairs=[(GR, O), (SR, O), (BG, O), (MN, O)],
        sieges=[('edirne', [BG], O, 0.6), ('shkoder', [MN], O, 0.5)],
        lines=[],
        labels=[],
    )

    # ================================================================= s02: 26 Oct 1912 OS
    st.paint(
        P(
            ll(23.85, 40.74),
            ll(23.68, 40.88),
            ll(23.55, 40.97),
            ll(23.35, 40.95),
            ll(23.12, 40.88),
            ll(22.88, 40.85),
            ll(22.62, 40.92),
            ll(22.42, 40.95),
            ll(22.20, 40.90),
            ll(21.98, 40.85),
            ll(21.90, 40.76),
            ll(21.75, 40.62),
            ll(21.60, 40.50),
            ll(21.48, 40.38),
            ll(21.30, 40.18),
            ll(21.22, 40.00),
            ll(21.25, 39.75),
            ll(22.0, 39.6),
            ll(24.6, 39.8),
            ll(24.6, 40.5),
        ),
        GR,
        'Greek-occupied (Army of Thessaly)',
        'Veria 16, Giannitsa 19-20, Thessaloniki 26 Oct 1912 OS; Chalkidiki',
        0.7,
        frm=O,
    )
    st.paint(z_athos(), O, 'Mount Athos (Ottoman until 2 Nov OS)', '', 0.5, frm=GR)
    st.paint(
        P(
            ll(20.55, 38.95),
            ll(20.60, 39.15),
            ll(20.78, 39.32),
            ll(20.88, 39.42),
            ll(21.02, 39.42),
            ll(21.10, 39.25),
            ll(21.05, 39.05),
        ),
        GR,
        'Greek-occupied (Army of Epirus)',
        'Preveza 21 Oct; Pente Pigadia 23-26 Oct 1912 OS',
        0.6,
        frm=O,
    )
    for isl in [ll(24.70, 40.68), ll(25.55, 40.47), ll(25.88, 40.17), ll(24.98, 39.53), ll(25.57, 38.58)]:
        try:
            st.paint(
                island(isl),
                GR,
                'Greek-occupied island',
                'Thasos, Samothrace, Imbros, Agios Efstratios, Psara: Oct 1912',
                0.7,
                frm=O,
            )
        except ValueError:
            pass
    # Serbia: rest of Kosovo, Skopje, Tetovo, Gostivar, Veles, Prilep, Štip-Kočani-Kratovo
    st.paint(
        P(
            ll(20.50, 42.88),
            ll(20.58, 42.62),
            ll(20.55, 42.42),
            ll(20.58, 42.30),
            ll(20.55, 42.20),
            ll(20.65, 42.02),
            ll(20.85, 41.75),
            ll(21.10, 41.58),
            ll(21.30, 41.40),
            ll(21.40, 41.25),
            ll(21.62, 41.22),
            ll(21.88, 41.30),
            ll(22.10, 41.42),
            ll(22.32, 41.58),
            ll(22.48, 41.72),
            ll(22.55, 41.98),
            ll(22.62, 42.20),
            ll(22.9, 42.5),
            ll(21.5, 43.2),
        ),
        SR,
        'Serbian-occupied',
        'Prizren 17, Veles 17, Prilep 20-23 Oct 1912 OS',
        0.6,
        frm=O,
    )
    st.paint(
        P(ll(19.30, 43.60), ll(19.70, 43.45), ll(19.95, 43.30), ll(20.05, 43.10), ll(19.85, 43.00), ll(19.55, 43.20)),
        SR,
        'Serbian-occupied (Javor brigade)',
        'Nova Varoš, Sjenica, Prijepolje: October 1912',
        0.45,
        frm=O,
    )
    # Montenegro: Pljevlja, Peć, Đakovica, Rožaje
    st.paint(
        P(
            ll(19.00, 43.60),
            ll(19.32, 43.55),
            ll(19.55, 43.25),
            ll(20.05, 43.05),
            ll(20.35, 42.88),
            ll(20.55, 42.65),
            ll(20.55, 42.40),
            ll(20.40, 42.28),
            ll(20.05, 42.30),
            ll(19.80, 42.42),
            ll(19.5, 42.6),
        ),
        MN,
        'Montenegrin-occupied',
        'Pljevlja 15, Peć 17, Đakovica 22 Oct 1912 OS (Đakovica jointly with Serbs)',
        0.55,
        frm=O,
    )
    st.paint(
        P(
            ll(19.25, 42.52),
            ll(19.70, 42.50),
            ll(19.85, 42.30),
            ll(19.70, 42.10),
            ll(19.55, 42.02),
            ll(19.40, 42.00),
            ll(19.30, 41.90),
            ll(19.20, 42.0),
        ),
        MN,
        'Montenegrin-occupied (around Shkodër)',
        'siege of Shkodër from late Oct 1912',
        0.5,
        frm=O,
    )
    st.paint(z_shkoder_pocket(), O, 'Shkodër fortress (Ottoman, besieged)', 'Hasan Riza Pasha, later Essad Pasha', 0.7, frm=MN)
    # Bulgaria: eastern Macedonia (Struma, Serres, Drama, Kavala, Strumica, Doiran, Kilkis)
    st.paint(
        P(
            ll(22.48, 41.72),
            ll(22.32, 41.58),
            ll(22.40, 41.40),
            ll(22.58, 41.22),
            ll(22.75, 41.05),
            ll(22.90, 40.92),
            ll(23.10, 40.92),
            ll(23.35, 40.97),
            ll(23.55, 40.99),
            ll(23.85, 40.80),
            ll(24.40, 40.85),
            ll(24.76, 40.86),
            ll(24.76, 41.15),
            ll(24.55, 41.35),
            ll(24.30, 41.55),
            ll(24.2, 42.0),
            ll(23.0, 42.4),
            ll(22.62, 42.20),
        ),
        BG,
        'Bulgarian-occupied (7th Rila Division, eastern Macedonia)',
        'Struma valley; Serres 24 Oct, Kilkis 25 Oct 1912 OS; Drama and Kavala about the same days (dates approximate)',
        0.5,
        frm=O,
    )
    st.paint(
        P(
            ll(24.30, 41.55),
            ll(24.65, 41.35),
            ll(25.00, 41.28),
            ll(25.40, 41.25),
            ll(25.70, 41.35),
            ll(25.95, 41.55),
            ll(26.15, 41.73),
            ll(25.6, 42.1),
            ll(24.3, 41.95),
        ),
        BG,
        'Bulgarian-occupied (Rhodopes)',
        'Rhodope detachment and Kardzhali detachment',
        0.5,
        frm=O,
    )
    st.paint(
        P(
            ll(26.40, 41.58),
            ll(26.55, 41.42),
            ll(26.85, 41.30),
            ll(27.15, 41.12),
            ll(27.45, 40.98),
            ll(28.05, 41.02),
            ll(28.05, 41.30),
            ll(28.10, 41.55),
            ll(28.3, 41.9),
            ll(27.0, 41.8),
        ),
        BG,
        'Bulgarian-occupied (after Lule Burgas)',
        'Lule Burgas-Bunar Hisar 15-20 Oct 1912 OS; Ottomans fall back on Çatalca (front approximate)',
        0.4,
        frm=O,
    )
    st.paint(
        z_adrianople_pocket(),
        O,
        'Adrianople fortress (Ottoman, besieged)',
        'invested by the Bulgarian 2nd Army with two Serbian divisions',
        0.75,
        frm=BG,
    )
    stage(
        id='s02_late_oct_1912',
        state=st.copy(),
        war_pairs=[(GR, O), (SR, O), (BG, O), (MN, O)],
        sieges=[('edirne', [BG, SR], O, 0.8), ('shkoder', [MN], O, 0.7)],
        lines=[],
        labels=[('Thessaloniki: Greek entry 26 Oct OS; Bulgarian brigade follows', 'thessaloniki')],
    )

    # ================================================================= s02b: 8 Nov 1912 OS
    st.paint(z_athos(), GR, 'Greek-occupied (Mount Athos)', 'landing 2 Nov 1912 OS', 0.7, frm=O)
    # Serbs: Bitola, Kruševo, Kičevo, Ohrid, Struga, Resen, Debar
    st.paint(
        P(
            ll(20.50, 41.60),
            ll(20.55, 41.25),
            ll(20.65, 41.08),
            ll(20.80, 40.95),
            ll(21.03, 40.88),
            ll(21.45, 40.93),
            ll(21.82, 40.98),
            ll(22.05, 41.10),
            ll(22.25, 41.15),
            ll(22.48, 41.15),
            ll(22.40, 41.40),
            ll(22.2, 41.5),
            ll(21.6, 41.3),
            ll(21.1, 41.6),
            ll(20.85, 41.8),
        ),
        SR,
        'Serbian-occupied',
        'Monastir (Bitola) 5-6 Nov, Ohrid and Debar early Nov 1912 OS',
        0.6,
        frm=O,
    )
    # Serbian column through northern Albania (Lumë) towards Lezhë
    st.paint(
        corridor(['prizren', ll(20.42, 42.08), ll(20.05, 42.02), ll(19.85, 41.90), ll(19.62, 41.80)], 230),
        SR,
        'Serbian column (Lumë - Lezhë)',
        'Coastal Detachment marching to the Adriatic',
        0.4,
        frm=O,
    )
    # Greeks: Florina, Amyntaio, Arnissa, Kailar
    st.paint(
        P(
            ll(21.40, 40.93),
            ll(21.82, 40.98),
            ll(22.05, 41.08),
            ll(22.30, 41.02),
            ll(22.20, 40.85),
            ll(21.75, 40.60),
            ll(21.45, 40.48),
            ll(21.35, 40.62),
            ll(21.30, 40.80),
        ),
        GR,
        'Greek-occupied',
        'Arnissa 5 Nov, Florina 7 Nov 1912 OS',
        0.6,
        frm=O,
    )
    st.paint(circle('himare', 110), GR, 'Chimara (Greek, Spyromilios)', 'Chimara rising, 5-6 Nov 1912 OS', 0.6, frm=O)
    for isl in [ll(26.25, 39.10), ll(26.20, 37.60)]:  # Lesbos, Ikaria
        try:
            st.paint(
                island(isl),
                GR,
                'Greek-occupied island',
                'Mytilene landing 8 Nov (interior until 8 Dec); Ikaria 4 Nov 1912 OS',
                0.6,
                frm=O,
            )
        except ValueError:
            pass
    # Bulgaria: Western Thrace and southern East Thrace up to Bulair
    st.paint(
        P(
            ll(24.76, 40.86),
            ll(26.06, 40.72),
            ll(26.62, 40.62),
            ll(26.90, 40.50),
            ll(27.30, 40.70),
            ll(28.05, 41.02),
            ll(28.10, 41.55),
            ll(28.3, 41.9),
            ll(26.0, 41.9),
            ll(24.76, 41.15),
        ),
        BG,
        'Bulgarian-occupied',
        "Western Thrace: Dedeagach reached 6-8 Nov 1912 OS; Yaver Pasha's corps cut off on the lower Maritsa",
        0.5,
        frm=O,
    )
    st.paint(
        P(ll(28.05, 41.02), ll(28.05, 41.30), ll(28.10, 41.55), ll(28.62, 41.36), 'catalca', ll(28.52, 41.06)),
        BG,
        'Bulgarian-occupied (before Çatalca)',
        'First battle of Çatalca 4-5 Nov 1912 OS',
        0.6,
        frm=O,
    )
    st.paint(z_adrianople_pocket(), O, 'Adrianople fortress (Ottoman, besieged)', '', 0.75, frm=BG)
    stage(
        id='s02b_early_nov_1912',
        state=st.copy(),
        war_pairs=[(GR, O), (SR, O), (BG, O), (MN, O)],
        sieges=[('edirne', [BG, SR], O, 0.85), ('shkoder', [MN], O, 0.75)],
        lines=[],
        extra_fronts=[(catalca_line(), [BG, O], 'Çatalca lines', 0.7)],
        labels=[("Yaver Pasha's corps (surrenders at Merhamli 15 Nov OS)", ll(26.25, 40.98))],
    )

    # ================================================================= s03: armistice 20 Nov 1912 OS
    # Greece: Kastoria, Grammos, Metsovo, Epirus front before Bizani; Imbros/Chios
    st.paint(
        P(
            ll(21.03, 40.88),
            ll(20.95, 40.70),
            ll(21.00, 40.45),
            ll(21.05, 40.25),
            ll(21.20, 39.90),
            ll(21.20, 39.78),
            ll(21.05, 39.62),
            ll(20.85, 39.55),
            ll(20.62, 39.42),
            ll(20.38, 39.30),
            ll(20.3, 39.0),
            ll(21.6, 39.5),
            ll(21.6, 40.9),
        ),
        GR,
        'Greek-occupied',
        'Kastoria 14 Nov 1912 OS; Metsovo; Epirus army before Bizani (line approximate)',
        0.5,
        frm=O,
    )
    try:
        st.paint(
            island(ll(26.00, 38.38)),
            GR,
            'Greek-occupied island',
            'Chios: landing 11 Nov, garrison holds the interior until 20 Dec 1912 OS',
            0.55,
            frm=O,
        )
    except ValueError:
        pass
    # Serbia: central Albania north of the Shkumbin, Durrës
    st.paint(
        P(
            ll(19.42, 41.85),
            ll(19.62, 41.95),
            ll(19.80, 42.05),
            ll(20.10, 42.10),
            ll(20.45, 42.15),
            ll(20.60, 41.95),
            ll(20.50, 41.55),
            ll(20.62, 41.20),
            ll(20.40, 41.12),
            ll(20.10, 41.08),
            ll(19.75, 41.02),
            ll(19.40, 40.98),
            ll(19.2, 41.4),
        ),
        SR,
        'Serbian-occupied (northern and central Albania)',
        'Lezhë, Tirana, Elbasan; Durrës 16 Nov 1912 OS; line of the Shkumbin approximate',
        0.45,
        frm=O,
    )
    st.paint(
        P(
            ll(19.25, 42.55),
            ll(19.80, 42.50),
            ll(20.10, 42.25),
            ll(19.80, 42.06),
            ll(19.62, 41.96),
            ll(19.42, 41.86),
            ll(19.25, 41.9),
        ),
        MN,
        'Montenegrin-occupied (northern Albania)',
        'Malësia, Medua; siege of Shkodër',
        0.45,
        frm=[O, SR],
    )
    st.paint(z_shkoder_pocket(), O, 'Shkodër fortress (Ottoman, besieged)', '', 0.75, frm=[MN, SR])
    # Albanian provisional government (Vlorë) with Ottoman Western Army remnants
    st.paint(
        P(
            ll(19.40, 40.98),
            ll(19.75, 41.02),
            ll(20.10, 41.06),
            ll(20.22, 40.85),
            ll(20.15, 40.60),
            ll(19.95, 40.40),
            ll(19.65, 40.27),
            ll(19.3, 40.3),
        ),
        AL,
        'Albanian provisional government (Vlorë) / Ottoman Western Army',
        "Independence proclaimed at Vlorë 15/28 Nov 1912; Djavid Pasha's corps around Berat (extent approximate)",
        0.35,
        frm=O,
    )
    # Bulgaria: whole Thrace except Çatalca, Gallipoli, Adrianople; Štip-Kočani and east-of-Vardar zone
    st.paint(
        P(
            ll(24.0, 41.9),
            ll(24.76, 40.86),
            ll(26.06, 40.72),
            ll(26.62, 40.62),
            ll(26.88, 40.49),
            ll(28.05, 41.0),
            ll(28.62, 41.36),
            ll(28.6, 42.0),
            ll(25.0, 42.5),
        ),
        BG,
        'Bulgarian-occupied',
        'Yaver Pasha surrendered at Merhamli 15 Nov 1912 OS',
        0.6,
        frm=O,
    )
    st.paint(
        z_bg_zone_1913(),
        BG,
        'Bulgarian-occupied (Macedonia)',
        'Bulgarian administration in Štip-Kočani and east of the Vardar (transfer from Serbian troops, date approximate)',
        0.4,
        frm=[SR, O],
    )
    st.paint(z_adrianople_pocket(), O, 'Adrianople fortress (Ottoman, besieged)', '', 0.8, frm=BG)
    stage(
        id='s03_armistice_nov_1912',
        state=st.copy(),
        war_pairs=[(GR, O), (SR, O), (BG, O), (MN, O)],
        sieges=[('edirne', [BG, SR], O, 0.9), ('ioannina', [GR], O, 0.8), ('shkoder', [MN, SR], O, 0.85)],
        extra_fronts=[
            (catalca_line(), [BG, O], 'Çatalca lines (armistice line)', 0.8),
            (bulair_line(), [BG, O], 'Bulair lines', 0.65),
        ],
        lines=[],
        labels=[('Armistice of Çatalca 20 Nov / 3 Dec 1912 (Greece did not sign)', ll(27.6, 41.35))],
    )

    # ================================================================= s04: spring 1913 (10 Apr OS)
    st.paint(
        z_n_epirus(),
        GR,
        'Greek-occupied (Epirus and Korytsa)',
        'Korytsa 7 Dec 1912, Ioannina 21 Feb, Argyrokastro 3 Mar, Tepeleni 6 Mar 1913 OS',
        0.6,
        frm=[O, AL],
    )
    try:
        st.paint(
            island(ll(26.85, 37.73)),
            GR,
            'Greek-occupied island',
            'Samos: union proclaimed Nov 1912, Greek troops Mar 1913',
            0.6,
            frm=O,
        )
    except ValueError:
        pass
    st.paint(
        z_adrianople_pocket(),
        BG,
        'Bulgarian-occupied (Adrianople)',
        'Adrianople stormed 13 Mar 1913 OS (Bulgarian 2nd Army with Serbian 2nd Army)',
        0.85,
        frm=O,
    )
    st.paint(
        z_shkoder_pocket(), MN, 'Montenegrin-occupied (Shkodër)', 'Essad Pasha hands over Shkodër 10 Apr 1913 OS', 0.8, frm=O
    )
    stage(
        id='s04_spring_1913_sieges',
        state=st.copy(),
        war_pairs=[(MN, O)],
        sieges=[],
        extra_fronts=[
            (catalca_line(), [BG, O], 'Çatalca lines (2nd battle Mar 1913; truce 1/14 Apr)', 0.8),
            (bulair_line(), [BG, O], 'Bulair lines', 0.65),
        ],
        lines=[],
        labels=[('Serbian troops leaving the Albanian coast (April 1913)', 'durres')],
    )

    # ================================================================= s05: Treaty of London 17/30 May 1913
    alb = z_albania_1913()
    st.paint(
        alb,
        AL,
        'Albania (recognised in principle)',
        'Serbian and Montenegrin troops withdrawn to the London-conference frontier (approximate)',
        0.5,
        frm=[SR, MN, O],
    )
    st.paint(
        circle('shkoder', 260),
        NZ,
        'Shkodër: international (Great Powers) administration',
        'Montenegro evacuates 1/14 May 1913; international naval detachment',
        0.6,
        frm=[MN, AL],
    )
    stage(
        id='s05_treaty_london',
        state=st.copy(),
        war_pairs=[],
        sieges=[],
        extra_fronts=[],
        lines=[
            (enos_midia(), 'Enos-Midia line (Treaty of London)', 0.75),
            (albania_ne_border(), 'Albanian frontier (London conference, approximate)', 0.45),
        ],
        labels=[('Ceded to the allies; Bulgarian troops still at Çatalca', ll(27.4, 41.2))],
    )

    # ================================================================= s06: eve of the second war, 15 Jun 1913 OS
    stage(
        id='s06_eve_second_war',
        state=st.copy(),
        war_pairs=[],
        sieges=[],
        extra_fronts=[
            (gr_bg_contact_1913(), [GR, BG], 'Greek-Bulgarian line of contact', 0.55),
            (sr_bg_contact_1913(), [SR, BG], 'Serbian-Bulgarian line of contact (Zletovska-Bregalnica-Vardar)', 0.5),
        ],
        lines=[(enos_midia(), 'Enos-Midia line (Treaty of London)', 0.75)],
        labels=[('Bulgarian battalion in Thessaloniki', 'thessaloniki')],
    )

    # ================================================================= s07: 10 Jul 1913 OS
    # Greeks: Kilkis, Doiran, Serres, Drama, Kavala, Struma to Kresna, up to the Mesta
    st.paint(
        P(
            ll(22.45, 41.20),
            ll(22.70, 41.35),
            ll(22.95, 41.42),
            ll(23.05, 41.65),
            ll(23.12, 41.80),
            ll(23.25, 41.80),
            ll(23.35, 41.60),
            ll(23.55, 41.55),
            ll(23.80, 41.50),
            ll(24.00, 41.42),
            ll(24.20, 41.36),
            ll(24.45, 41.30),
            ll(24.62, 41.22),
            ll(24.75, 41.08),
            ll(24.78, 40.85),
            ll(23.8, 40.5),
            ll(22.5, 40.9),
        ),
        GR,
        'Greek-occupied (second war)',
        'Kilkis-Lachanas 19-21 Jun, Doiran 23 Jun, Serres 28 Jun, Drama 1 Jul 1913 OS; Kresna fighting from 8 Jul',
        0.6,
        frm=BG,
    )
    # Serbs: Štip, Kočani, Radoviš, Strumica up to Kalimanci
    st.paint(
        P(
            ll(22.62, 42.15),
            ll(22.72, 42.02),
            ll(22.70, 41.85),
            ll(22.75, 41.65),
            ll(22.85, 41.48),
            ll(22.75, 41.36),
            ll(22.45, 41.20),
            ll(22.0, 41.5),
            ll(22.2, 42.0),
        ),
        SR,
        'Serbian-occupied (after Bregalnica)',
        'Bregalnica 17-25 Jun 1913 OS; front held at Kalimanci by the Bulgarians (line approximate)',
        0.5,
        frm=BG,
    )
    # Serbs in north-west Bulgaria (Timok army)
    st.paint(
        P(
            ll(22.62, 44.20),
            ll(22.78, 44.02),
            ll(22.82, 43.80),
            ll(22.85, 43.58),
            ll(22.70, 43.40),
            ll(22.45, 43.40),
            ll(22.3, 43.9),
        ),
        SR,
        'Serbian-occupied (Timok army, NW Bulgaria)',
        'Belogradchik area; Vidin besieged',
        0.4,
        frm=BG,
    )
    st.paint(circle('vidin', 130), BG, 'Vidin (Bulgarian, besieged)', '', 0.6, frm=SR)
    # Romanians: Southern Dobruja and the Danube army
    rob = ro_bg_border()
    st.paint(
        Polygon(rob + L(ll(28.6, 43.4), ll(28.6, 44.5), ll(26.4, 44.4))).buffer(0),
        RO,
        'Romanian-occupied (Southern Dobruja)',
        'crossed 27 Jun 1913 OS, no resistance',
        0.7,
        frm=BG,
    )
    st.paint(
        P(
            ll(22.95, 43.92),
            ll(23.40, 43.85),
            ll(24.20, 43.72),
            ll(24.95, 43.68),
            ll(24.95, 43.30),
            ll(24.75, 43.05),
            ll(24.35, 42.92),
            ll(23.95, 42.95),
            ll(23.70, 42.90),
            ll(23.45, 42.78),
            ll(23.20, 42.88),
            ll(23.05, 43.15),
            ll(22.90, 43.45),
            ll(22.88, 43.65),
        ),
        RO,
        'Romanian-occupied (Danube army)',
        'crossed the Danube 1-2 Jul; Ferdinand 5 Jul, Vratsa 7 Jul, Vrazhdebna near Sofia 10 Jul 1913 OS',
        0.5,
        frm=BG,
    )
    # Ottomans east of the Maritsa, Adrianople retaken
    st.paint(
        P(
            ll(26.04, 40.70),
            ll(26.20, 40.95),
            ll(26.35, 41.25),
            ll(26.50, 41.45),
            ll(26.40, 41.62),
            ll(26.45, 41.80),
            ll(26.65, 41.95),
            ll(27.10, 41.95),
            ll(27.70, 41.85),
            ll(28.05, 41.90),
            ll(28.6, 41.5),
            ll(27.5, 40.4),
        ),
        O,
        'Ottoman re-occupation of eastern Thrace',
        'crossed the Enos-Midia line 7 Jul; Adrianople 9-10 Jul 1913 OS (extent approximate)',
        0.5,
        frm=BG,
    )
    stage(
        id='s07_second_war_july',
        state=st.copy(),
        war_pairs=[(GR, BG), (SR, BG), (RO, BG), (O, BG), (MN, BG)],
        sieges=[('vidin', [SR], BG, 0.6)],
        extra_fronts=[],
        lines=[(enos_midia(), 'Enos-Midia line (Treaty of London)', 0.75)],
        labels=[('Kresna gorge', 'kresna')],
    )

    # ================================================================= s08: armistice 18/31 Jul 1913
    st.paint(
        P(
            ll(23.05, 41.65),
            ll(23.00, 41.85),
            ll(23.00, 42.02),
            ll(23.15, 42.08),
            ll(23.25, 41.95),
            ll(23.40, 41.75),
            ll(23.60, 41.68),
            ll(23.85, 41.62),
            ll(24.00, 41.45),
            ll(23.5, 41.4),
        ),
        GR,
        'Greek-occupied (Struma valley to Gorna Dzhumaya)',
        'Kresna 13-18 Jul, Gorna Dzhumaya 16 Jul 1913 OS; Nevrokop (line approximate, Greek army partly enveloped)',
        0.45,
        frm=BG,
    )
    st.paint(
        P(
            ll(24.78, 40.85),
            ll(24.76, 41.08),
            ll(24.80, 41.22),
            ll(25.20, 41.25),
            ll(25.60, 41.22),
            ll(26.00, 41.15),
            ll(26.22, 41.02),
            ll(26.16, 40.85),
            ll(26.04, 40.70),
            ll(25.0, 40.6),
        ),
        GR,
        'Greek-occupied (Western Thrace)',
        'Dedeagach landing 12 Jul, Xanthi 13 Jul, Komotini 16 Jul 1913 OS',
        0.5,
        frm=BG,
    )
    st.paint(
        P(
            ll(24.95, 43.68),
            ll(25.15, 43.62),
            ll(25.10, 43.20),
            ll(24.75, 42.85),
            ll(24.35, 42.72),
            ll(24.05, 42.68),
            ll(23.80, 42.80),
            ll(24.0, 43.2),
        ),
        RO,
        'Romanian-occupied (Danube army)',
        'Etropole and Zlatitsa 18 Jul 1913 OS',
        0.4,
        frm=BG,
    )
    st.paint(
        P(ll(26.35, 41.25), ll(26.25, 41.40), ll(26.20, 41.55), ll(26.30, 41.72), ll(26.40, 41.62), ll(26.50, 41.45)),
        O,
        'Ottoman re-occupation (west of the Maritsa)',
        'Dimotika area (approximate)',
        0.45,
        frm=BG,
    )
    stage(
        id='s08_armistice_july_1913',
        state=st.copy(),
        war_pairs=[(GR, BG), (SR, BG), (RO, BG), (O, BG), (MN, BG)],
        sieges=[('vidin', [SR], BG, 0.6)],
        extra_fronts=[],
        lines=[(enos_midia(), 'Enos-Midia line (Treaty of London)', 0.75)],
        labels=[('Ottoman cavalry raid reaches Yambol (12 Jul OS)', 'yambol')],
    )

    # ================================================================= s09: Treaty of Bucharest 28 Jul / 10 Aug 1913
    s9 = State()
    s9.pieces = [dict(p) for p in STAGES[0]['state'].pieces]
    S = s9
    # Romania
    S.paint(
        Polygon(rob + L(ll(28.6, 43.4), ll(28.6, 44.5), ll(26.4, 44.4))).buffer(0),
        RO,
        'Romania (Southern Dobruja, Bucharest)',
        'Turtucaia-Balchik line',
        0.75,
        frm=BG,
    )
    # Albania (London) - Greek occupation remains in the south
    S.paint(
        alb,
        AL,
        'Albania',
        "frontiers fixed by the London ambassadors' conference (north/east) and the Florence protocol (south, Dec 1913)",
        0.55,
        frm=O,
    )
    S.paint(circle('shkoder', 260), NZ, 'Shkodër: international administration', '', 0.6, frm=AL)
    S.paint(
        z_n_epirus(),
        GR,
        'Greek occupation (Northern Epirus)',
        'assigned to Albania by the Florence protocol (Dec 1913); evacuated 1914',
        0.55,
        frm=[AL, O],
    )
    # Montenegro and Serbia (Sanjak, Kosovo, Vardar Macedonia)
    mns = mn_sr_border()
    zmn = Polygon(mns + L(ll(20.52, 42.28), ll(20.2, 42.40), ll(19.6, 42.6), ll(18.8, 43.6), ll(19.38, 43.7))).buffer(0)
    S.paint(
        zmn,
        MN,
        'Montenegro (gains of 1912-13)',
        'western Sanjak, Peć, Đakovica, Plav-Gusinje; frontier with Serbia agreed Nov 1913 (approximate)',
        0.55,
        frm=O,
    )
    grs = gr_sr_border()
    zgr = Polygon(
        grs + gr_bg_border()[1:] + L(ll(25.0, 40.5), ll(24.0, 39.5), ll(20.0, 39.0), ll(19.6, 39.6)) + albania_s_border()[::-1]
    ).buffer(0)
    S.paint(zgr, GR, 'Greece (Macedonia and Epirus)', 'Greek-Serbian and Greek-Bulgarian frontiers of 1913', 0.65, frm=O)
    S.paint(z_pirin_bg(), BG, 'Bulgaria (Pirin Macedonia)', 'Strumica, Petrich, Nevrokop, Razlog', 0.6, frm=O)
    S.paint(
        P(ll(24.78, 40.84), ll(26.04, 40.70), ll(26.2, 41.0), ll(26.4, 41.6), ll(26.3, 42.0), ll(24.5, 42.0)),
        BG,
        'Bulgaria (Western Thrace)',
        'Greek troops evacuate in August 1913; Ottoman-backed "Provisional Government of Western Thrace" at Gümülcine Aug-Oct 1913 NS',
        0.5,
        frm=O,
    )
    S.paint(
        P(ll(18.9, 43.8), ll(23.2, 43.8), ll(23.2, 40.8), ll(18.9, 40.8), smooth=0),
        SR,
        'Serbia (Kosovo, eastern Sanjak, Vardar Macedonia)',
        '',
        0.65,
        frm=O,
    )
    # Ottoman Eastern Thrace de facto (as at the armistice)
    for p in STAGES[-1]['state'].pieces:
        if p['ctrl'] == O and p['geom'].intersects(P(ll(25.5, 40.5), ll(28.6, 40.5), ll(28.6, 42.2), ll(25.5, 42.2), smooth=0)):
            S.paint(
                p['geom'],
                O,
                'Ottoman Empire (eastern Thrace, re-occupied)',
                'de facto; settled by the Treaty of Constantinople',
                0.55,
                frm=BG,
            )
    # islands taken in 1912-13 stay under Greek occupation
    for p in STAGES[-1]['state'].pieces:
        if p['ctrl'] == GR and p['geom'].area < 400000:
            S.paint(
                p['geom'],
                GR,
                'Greek-held island',
                'final status left to the Great Powers (Feb 1914: Imbros and Tenedos to the Ottomans)',
                0.6,
                frm=O,
            )
    stage(
        id='s09_bucharest',
        state=S.copy(),
        war_pairs=[],
        sieges=[],
        extra_fronts=[],
        lines=[
            (ro_bg_border(), 'Romanian-Bulgarian frontier (Bucharest)', 0.55),
            (sr_bg_border(), 'Serbian-Bulgarian frontier (Bucharest)', 0.5),
            (gr_bg_border(), 'Greek-Bulgarian frontier (Bucharest)', 0.6),
            (gr_sr_border(), 'Greek-Serbian frontier (1913)', 0.6),
            (albania_ne_border(), 'Albanian frontier (London conference, approximate)', 0.45),
        ],
        labels=[('Greek occupation of Northern Epirus continues', 'gjirokaster')],
    )

    # ================================================================= s10: Constantinople 16/29 Sep and Athens 1/14 Nov 1913
    S = S.copy()
    zo = z_ottoman_after_constantinople()
    S.paint(
        P(ll(25.5, 40.6), ll(28.6, 40.6), ll(28.6, 42.3), ll(25.5, 42.3), smooth=0).difference(zo),
        BG,
        'Bulgaria (Treaty of Constantinople)',
        'Mustafa Pasha, Ortakeui, Malko Tarnovo kept by Bulgaria',
        0.6,
        frm=O,
    )
    S.paint(zo, O, 'Ottoman Empire (eastern Thrace)', 'Adrianople, Kirk Kilisse, Dimotika recovered', 0.65, frm=BG)
    stage(
        id='s10_constantinople_athens_1913',
        state=S.copy(),
        war_pairs=[],
        sieges=[],
        extra_fronts=[],
        lines=[
            (bg_ot_1913(), 'Bulgarian-Ottoman frontier (Treaty of Constantinople)', 0.55),
            (ro_bg_border(), 'Romanian-Bulgarian frontier (Bucharest)', 0.55),
            (sr_bg_border(), 'Serbian-Bulgarian frontier (Bucharest)', 0.5),
            (gr_bg_border(), 'Greek-Bulgarian frontier (Bucharest)', 0.6),
            (gr_sr_border(), 'Greek-Serbian frontier (1913)', 0.6),
            (mn_sr_border(), 'Serbian-Montenegrin frontier (Nov 1913, approximate)', 0.4),
            (albania_ne_border(), 'Albanian frontier (London conference, approximate)', 0.45),
            (albania_s_border(), 'Albanian-Greek frontier (Florence protocol, Dec 1913, approximate)', 0.4),
        ],
        labels=[('Greek occupation of Northern Epirus until 1914', 'gjirokaster')],
    )
    return STAGES
