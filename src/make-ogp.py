# シェア用の画像（ogp.png、1200x630）を作る。使い方: python src/make-ogp.py
import pathlib, re, subprocess, tempfile

root = pathlib.Path(__file__).resolve().parent.parent
page = (root / 'index.html').read_text(encoding='utf-8')
icons = re.search(r'<svg id="icons".*?</svg>', page, re.S).group(0)
use = lambda name: f'<svg><use href="#i-{name}"/></svg>'

def card(mine, name, text, nums):
    face = f'<i class="face me">{use("egg")}</i>' if mine else '<i class="face"><b class="crab"></b></i>'
    bar = ''.join(f'<span class="{k}">{use(k)}{v}</span>' for k, v in zip(('reply', 'rt', 'heart'), nums))
    return f'<article class="{"mine" if mine else ""}">{face}<div><h2>{name}</h2><p>{text}</p><footer>{bar}</footer></div></article>'

animals = re.findall(r"'(\w+)'", re.search(r'window\.ANIMALS = \[(.*?)\];', (root / 'replies.js').read_text(encoding='utf-8'), re.S).group(1))
at, rows = animals.index('crab'), -(-len(animals) // 6)
pos = f'{at % 6 * 20}% {at // 6 / (rows - 1) * 100}%'

html = f'''<!doctype html><meta charset="utf-8"><style>
* {{ box-sizing: border-box; margin: 0; }}
body {{ width: 1200px; height: 630px; overflow: hidden; display: grid; grid-template-columns: 500px 1fr; align-items: center; gap: 40px; padding: 0 60px; background: #3f5aa6; color: #fff; font-family: "Yu Gothic UI", Meiryo, sans-serif; }}
svg {{ width: 1.2em; height: 1.2em; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; vertical-align: -.25em; margin-right: 8px; }}
#icons {{ position: absolute; width: 0; height: 0; }}
.logo svg {{ width: 170px; height: 170px; stroke: none; }}
.logo {{ position: relative; margin-left: 74px; }}
.say {{ position: absolute; left: 58px; top: -46px; transform: translateX(-50%); color: #dbe2f6; font-size: 32px; font-weight: 700; line-height: 1.2; white-space: nowrap; }} /* ハトの頭の真上 */
h1 {{ font-size: 88px; line-height: 1.2; white-space: nowrap; }}
.lead {{ margin-top: 14px; font-size: 38px; font-weight: 700; line-height: 1.5; }}
.cards {{ display: grid; gap: 22px; }}
article {{ display: flex; gap: 20px; padding: 28px 28px 24px; border-radius: 20px; background: #fff; color: #1b1e2b; }}
article:not(.mine) {{ opacity: .82; }}
article > div {{ flex: 1; }}
h2 {{ font-size: 26px; }}
p {{ font-size: 30px; line-height: 1.5; }}
footer {{ display: flex; justify-content: space-between; margin-top: 12px; color: #646a80; font-size: 27px; }}
.mine .heart {{ color: #c73572; font-weight: 700; }}
.mine .heart svg {{ fill: currentColor; }}
.face {{ flex: none; display: grid; place-items: center; width: 76px; height: 76px; border-radius: 50%; background: #9fa1a6; color: #fff; }}
.me {{ background: #3f5aa6; --egg-bg: #3f5aa6; }}
.face svg {{ width: 68%; height: 68%; margin: 0; stroke: none; }}
.crab {{ width: 72%; height: 72%; background: url("{(root / 'animals.png').as_uri()}") {pos} / 600% {rows * 100}%; }}
</style>{icons}
<section><div class="logo">{use("hato")}<span class="say">＼ぼくはドバト！／</span></div><h1>ドパッター</h1><p class="lead">何を投稿しても、<br>必ず万バズ。</p></section>
<section class="cards">{card(True, "わたし", "コンビニのプリンが<br>おいしかった", ("340", "1.1万", "4.2万"))}{card(False, "味玉追加", "俺、天才かも！", ("0", "0", "0"))}</section>'''

chrome = r'C:\Program Files\Google\Chrome\Application\chrome.exe'
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as t:
    f = pathlib.Path(t) / 'ogp.html'
    f.write_text(html, encoding='utf-8')
    subprocess.run([chrome, '--headless', '--disable-gpu', f'--user-data-dir={t}/u', '--allow-file-access-from-files',
                    '--window-size=1200,630', '--hide-scrollbars', f'--screenshot={root / "ogp.png"}', f.as_uri()],
                   check=True, capture_output=True)
print('ogp.png')
