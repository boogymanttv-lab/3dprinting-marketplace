"""Rebuild the editorial keyword map from the Bing CSV (no credentials needed)."""
import csv
import sys
from pathlib import Path

with open(sys.argv[1], encoding="utf-8-sig", newline="") as source:
    rows = list(csv.DictReader(source))
if len(rows) != 115:
    raise SystemExit("Expected the 19.12.2026 report with 115 rows")

# Editorial classification by row in the supplied report, starting at 1.
groups = {
    "Брандови": [8, 21, 31, 32, 42, 45, 51, 55, 74, 82, 89, 104],
    "Локални търсения": [1, 12, 19, 20, 22, 24, 30, 34, 35, 48, 50, 63, 64, 70, 76, 78, 80, 84, 86, 95, 98, 100, 108, 110],
    "3D печат по поръчка": [29, 57, 69, 87],
    "Филаменти и материали": [2, 4, 5, 7, 15, 17, 23, 33, 36, 37, 38, 39, 43, 46, 47, 53, 54, 60, 65, 73, 77, 92, 93, 94, 101, 107, 111, 115],
    "Принтери и оборудване": [3, 25, 27, 28, 40, 41, 44, 49, 52, 58, 59, 61, 66, 67, 68, 71, 79, 81, 83, 88, 90, 91, 97, 99, 102, 103, 105, 106],
    "Готови изделия": [6, 9, 10, 11, 14, 16, 18, 26, 56, 72, 96, 112, 113, 114],
}
assigned = {i: group for group, indexes in groups.items() for i in indexes}
for i in range(1, 116):
    if i not in assigned:
        assigned[i] = "Бизнес и производители"
assert sum(len(v) for v in groups.values()) == len(set(i for v in groups.values() for i in v))

cities = {
    "варна": "varna", "софия": "sofia", "sofia": "sofia", "пловдив": "plovdiv",
    "русе": "ruse", "ruse": "ruse", "шумен": "shumen", "сливен": "sliven",
    "бургас": "burgas", "казанлък": "kazanlak", "смолян": "smolyan",
}
# Only cities present in the existing public sitemap are eligible.
public_cities = {"varna", "sofia", "plovdiv", "ruse", "shumen", "sliven", "burgas"}
targets = {
    "Брандови": None, "Локални търсения": "/category/uslugi",
    "3D печат по поръчка": "/category/uslugi", "Филаменти и материали": "/guides/pla",
    "Принтери и оборудване": "/listings", "Готови изделия": "/listings",
    "Бизнес и производители": "/stores",
}
def target(i, group, keyword):
    if group == "Брандови":
        return "/" if i == 21 else "Без целева страница за чужд/неясен бранд"
    if group == "Локални търсения":
        city = next((slug for name, slug in cities.items() if name in keyword.lower()), None)
        if city in public_cities:
            return "/grad/" + city
    if group == "Филаменти и материали" and "petg" in keyword.lower():
        return "/guides/petg"
    if group == "Филаменти и материали":
        return "/guides/pla" if "pla" in keyword.lower() else "/guides"
    return targets[group]

order = ["3D печат по поръчка", "Локални търсения", "Филаменти и материали",
         "Принтери и оборудване", "Готови изделия", "Бизнес и производители", "Брандови"]
out = ["# Карта на органичното търсене", "",
       "Източник: Bing Keyword Report, 19.12.2026, 115 фрази. Категориите са редакционна класификация по основно намерение. Малките обеми не доказват търсене с търговска стойност. Целите са съществуващи страници, без нови SEO комбинации.", "",
       "| Група | Фрази | Импресии | Кликвания |", "|---|---:|---:|---:|"]
for group in order:
    selected = [r for i, r in enumerate(rows, 1) if assigned[i] == group]
    out.append(f"| {group} | {len(selected)} | {sum(int(r['Impressions']) for r in selected)} | {sum(int(r['Clicks']) for r in selected)} |")
for group in order:
    out.extend(["", "## " + group, "", "| Фраза | Импресии | Кликвания | Съществуваща цел |", "|---|---:|---:|---|"])
    for i, row in enumerate(rows, 1):
        if assigned[i] != group:
            continue
        keyword = row["Keyword"].replace("|", " ")
        dest = target(i, group, keyword)
        link = f"[{dest}]({dest})" if dest and dest.startswith("/") else dest
        out.append(f"| {keyword} | {row['Impressions']} | {row['Clicks']} | {link} |")
out.extend(["", "## Съдържание и партньорства", "",
    "- Разшири съществуващия FDM наръчник с примерен бриф за запитване и контролен списък за допуски. Свържи го с /category/uslugi и /requests/new.",
    "- Подобри наръчниците PLA и PETG с проверими таблици за приложения и ограничения. Свържи ги с реални обяви, когато има такива.",
    "- Предложи на местни makerspace организации, университетски лаборатории и доставчици доброволно да споделят полезни ръководства. Поискай технически преглед и разрешение за цитиране.",
    "- Обмисли калкулатор за ориентировъчен разход на материал с ясно посочени входни данни. Не публикувай автоматично генерирани градски страници.", ""])
Path("docs/seo-organic-growth-map.md").write_text("\n".join(out), encoding="utf-8")
