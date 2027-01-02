"""Check static portfolio references and accessible navigation; no external URL requests."""
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, unquote
import json
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://zimi.uz/"

class Document(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids=set();self.duplicates=set();self.links=[];self.missing_alt=[]
    def handle_starttag(self,tag,attrs):
        attrs=dict(attrs)
        if "id" in attrs:
            id=attrs["id"]
            if id in self.ids:self.duplicates.add(id)
            self.ids.add(id)
        for attr in ("href","src"):
            if tag in {"a","link","script","img","source"} and attr in attrs:self.links.append(attrs[attr])
        if tag=="img" and "alt" not in attrs:self.missing_alt.append(attrs.get("src","?"))

def check_page(root,page):
    """Local links, anchors, unique ids and alt text of one page."""
    doc=Document();doc.feed(page.read_text())
    name=page.relative_to(root).as_posix()
    failures=[f"{name}: duplicate id: {id}" for id in sorted(doc.duplicates)]
    failures += [f"{name}: missing alt attribute: {p}" for p in doc.missing_alt]
    checked=0
    for link in doc.links:
        parts=urlsplit(link)
        if parts.scheme or parts.netloc: continue
        if parts.path:
            base=root if parts.path.startswith("/") else page.parent
            path=(base/unquote(parts.path).lstrip("/")).resolve()
            if path.is_dir(): path/="index.html"
            if not path.is_relative_to(root.resolve()) or not path.is_file():
                failures.append(f"{name}: missing local reference: {link}")
            elif parts.fragment and path.suffix==".html":
                target=Document();target.feed(path.read_text())
                if unquote(parts.fragment) not in target.ids:
                    failures.append(f"{name}: missing anchor: {link}")
        elif parts.fragment and unquote(parts.fragment) not in doc.ids:
            failures.append(f"{name}: missing anchor: {link}")
        checked+=1
    return failures,checked

def verify(root=ROOT):
    failures=[];checked=0;titles=set();descriptions=set()
    listed=re.findall(r"<loc>(.*?)</loc>",(root/"sitemap.xml").read_text())
    for page in [root/"index.html",root/"404.html",*sorted((root/"projects").glob("*/index.html"))]:
        found,count=check_page(root,page);failures+=found;checked+=count
        if page.name=="404.html": continue
        text=page.read_text();name=page.relative_to(root).as_posix()
        for label,pattern,seen in (("title",r"<title>(.*?)</title>",titles),
                                   ("description",r'<meta name="description" content="(.*?)">',descriptions)):
            match=re.search(pattern,text)
            if not match or match.group(1) in seen: failures.append(f"{name}: missing or repeated {label}")
            else: seen.add(match.group(1))
        if ORIGIN+name.removesuffix("index.html") not in listed: failures.append(f"{name}: not in the sitemap")
        for block in re.findall(r'<script type="application/ld\+json">(.*?)</script>',text,re.S):
            try: json.loads(block)
            except ValueError: failures.append(f"{name}: malformed structured data")
    html=(root/"index.html").read_text()
    schema=re.search(r'<script type="application/ld\+json">(.*?)</script>',html,re.S)
    try:
        graph=json.loads(schema.group(1))["@graph"]
        profile=next(item for item in graph if item["@type"]=="ProfilePage")
        person=profile["mainEntity"]
        if (person["@type"]!="Person" or person["name"]!="Azimjon Yusupov"
            or "ZimiDev" not in person["alternateName"] or person["url"]!="https://zimi.uz/"
            or person["jobTitle"]!="Software and AI Engineer"):
            failures.append("Invalid professional identity structured data")
        for image in person.get("image",[]):
            if not image.startswith(ORIGIN) or not (root/image[len(ORIGIN):]).is_file():
                failures.append("Missing structured data image: "+image)
        if datetime.fromisoformat(profile["dateModified"]).tzinfo is None:
            failures.append("dateModified needs a time zone")
    except (AttributeError,KeyError,TypeError,ValueError,StopIteration):
        failures.append("Missing or malformed professional identity structured data")
    for cls in ("github-metrics","leet-main","stats-meta","linkedin-metrics"):
        if f'<div class="{cls}" data-nosnippet>' not in html:
            failures.append("Missing search snippet control: "+cls)
    for loc in listed:
        page=root/loc[len(ORIGIN):]/"index.html"
        if not loc.startswith(ORIGIN) or not page.is_file():
            failures.append("Sitemap address without a page: "+loc)
        elif f'<link rel="canonical" href="{loc}">' not in page.read_text():
            failures.append("Canonical does not match the sitemap: "+loc)
    data=json.loads((root/"data/leetcode.json").read_text())
    keys=("solvedProblem","easySolved","mediumSolved","hardSolved")
    if not all(type(data.get(k)) is int and data[k]>=0 for k in keys):
        failures.append("Invalid saved statistics")
    elif data[keys[0]]!=sum(data[k] for k in keys[1:]):
        failures.append("Saved LeetCode counts disagree")
    if not data.get("checkedAt"):failures.append("Saved statistics missing date")
    if failures:raise SystemExit("\n".join(failures))
    print(f"PASS: {checked} local references, unique element IDs, image alt attributes and saved LeetCode snapshot.")
if __name__=="__main__":verify(Path(sys.argv[1]).resolve() if len(sys.argv)>1 else ROOT)
