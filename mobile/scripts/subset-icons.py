"""Cuts Ionicons down to the glyphs named in src/ui/iconNames.ts, for the web build.

The whole font is 390 KB, and no icon draws until it has arrived. Run it with
`npm run build:icons` after adding an icon; it needs fontTools (`pip3 install fonttools`).
"""
import json
import re
from pathlib import Path

from fontTools import subset

ROOT = Path(__file__).resolve().parent.parent
VENDOR = ROOT / "node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons"
OUT = ROOT / "assets/fonts"

source = (ROOT / "src/ui/iconNames.ts").read_text()
names = sorted(set(re.findall(r"^  \w+: '([a-z0-9-]+)',$", source, re.M)))
glyphs = json.loads((VENDOR / "glyphmaps/Ionicons.json").read_text())
chosen = {name: glyphs[name] for name in names}

options = subset.Options(layout_features=[], hinting=False, notdef_outline=True)
font = subset.load_font(str(VENDOR / "Fonts/Ionicons.ttf"), options)
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=chosen.values())
subsetter.subset(font)
OUT.mkdir(parents=True, exist_ok=True)
subset.save_font(font, str(OUT / "IoniconsSubset.ttf"), options)
(OUT / "IoniconsSubset.json").write_text(json.dumps(chosen, indent=2) + "\n")
print(f"{len(chosen)} icons, {(OUT / 'IoniconsSubset.ttf').stat().st_size} bytes")
