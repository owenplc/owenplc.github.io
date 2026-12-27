"""Локальная сверка элементов с каталогом без сетевых запросов."""

import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path


ROOT = Path(__file__).resolve().parent
BASE = "{http://www.w3.org/XML/1998/namespace}base"
LIBRARY = "https://pravtru.github.io/"
SVG = "{http://www.w3.org/2000/svg}"


def check(condition, message):
    if not condition:
        raise ValueError(message)


def enabled(node, values):
    """Условия выбора групп и клемм в ПР200 и ПРМ."""
    for term in node.get("IF", "").split():
        match = re.fullmatch(r"(\w+)([=>])(\d+)", term)
        check(match, f"Неизвестное условие {term}")
        key, op, expected = match.groups()
        if op == "=" and values[key] != expected:
            return False
        if op == ">" and int(values[key]) <= int(expected):
            return False
    return True


def check_device(root, device):
    options = root.findall('var[@device="true"]/opt')
    for option in options or [ET.Element("opt")]:
        values = {k[5:]: v for k, v in option.items() if k.startswith("data-")}
        pins = {}
        for group in device.findall(SVG + "Group"):
            check(group.get("side") in ("L", "R") and group.get("block"), "Неполная группа")
            if not enabled(group, values):
                continue
            for pin in group.findall(SVG + "Pin"):
                if enabled(pin, values):
                    number = pin.get("n")
                    check(number and number not in pins, f"Повтор или пропуск клеммы {number}")
                    pins[number] = pin.get("requires", "").split()
        check(pins, "Нет активных клемм")
        for number, required in pins.items():
            missing = set(required) - pins.keys()
            check(not missing, f"У клеммы {number} нет связанных клемм {missing}")


def check_reference(root, entry):
    protocol = root.find("PROTOCOL")
    settings = root.find("PARAMETERS")
    check((protocol is not None) == (settings is not None) == bool(entry.get("modbus")),
          "Сверьте PROTOCOL и PARAMETERS с каталогом")
    if protocol is None:
        check("registers" not in entry, "Указано число регистров без протокола")
        return
    check(protocol.get("name") == entry["modbus"] and protocol.get("interface"),
          "Проверьте название протокола и интерфейс")
    for section in (protocol, settings):
        check(re.match(r"https://(?:(?:docs|shop)\.)?owen\.ru/.+", section.get("source", "")),
              f"Нет источника ОВЕН для {section.tag}")
    params = settings.findall("GROUP/PARAM")
    registers = protocol.findall("REGISTER")
    check(params and all(p.get("code") for p in params), "Не заданы параметры настройки")
    check(all(r.get("address") or r.get("check") == "true" for r in registers),
          "Не отмечен регистр без подтверждённого адреса")
    count = 0
    for node in registers + params:
        check(node.get("name") and node.get("access"), "Нет названия или режима доступа")
        for attr in ("address", "ram"):
            if attr in node.attrib:
                check(re.fullmatch("[0-9A-F]{4}", node.get(attr)),
                      f"Ожидается HEX для {node.get('name')}")
        count += "address" in node.attrib
    check(count == entry.get("registers", 0), "Число строк с адресами расходится с каталогом")


def check_element(path, item, entry):
    root = ET.parse(path).getroot()
    check(root.tag == "El" and root.get("Name"), "Ожидается именованный элемент El")
    for tag in ("TYPE", "SNAME", "MARK", "UNIT"):
        check(root.findtext(tag), f"Нет {tag}")
    check(root.findtext("MAKER") == "ОВЕН", "Неверный изготовитель")
    check(root.findtext("FAMILY") == item["model"], "Неверное семейство")
    check(root.findtext("SOURCE") == item["url"] and item["url"].startswith("https://owen.ru/"),
          "Источник расходится с каталогом")
    check_reference(root, entry)
    views = [svg.get("tip") for svg in root.findall(SVG + "svg")]
    check(views == entry.get("views", []) and set(views) <= {"SA", "SP", "SV", "PL"},
          "Виды схем расходятся с каталогом")
    if views:
        check(root.get(BASE) == LIBRARY, "Не задан адрес блоков pravtru")
    for var in root.findall("var"):
        choices = [opt.get("value") for opt in var.findall("opt")]
        if choices:
            check(var.get("default") in choices and len(choices) == len(set(choices)),
                  f"Неверные варианты параметра {var.get('id')}")
    for device in root.iter(SVG + "Device"):
        check_device(root, device)
    marks = {root.findtext("MARK")}
    marks.update(a.text for a in root.findall("ALIAS"))
    marks.update(opt.get("value") for opt in root.findall('var[@id="MARK"]/opt'))
    marks.update(opt.get("data-art").removesuffix(" [М01]") for opt in root.findall('var/opt[@data-art]'))
    return marks


def main():
    # В elements.js одна запись каталога занимает одну строку JSON.
    lines = (ROOT / "elements.js").read_text(encoding="utf-8").splitlines()
    items = [json.loads(line.strip().rstrip(",")) for line in lines if line.lstrip().startswith('{"model"')]
    check(items, "Не найдены записи каталога")
    filenames = set()
    drawings = 0
    for item in items:
        marks = set()
        check(item.get("xml"), f"Нет XML у {item['model']}")
        drawings += any(entry.get("views") for entry in item["xml"])
        for entry in item["xml"]:
            name = entry["file"] + ".xml"
            check(re.fullmatch(r"[a-zA-Z0-9_]+\.xml", name) and name not in filenames, f"Проверьте имя {name}")
            filenames.add(name)
            try:
                marks.update(check_element(ROOT / name, item, entry))
            except (ValueError, KeyError, ET.ParseError) as error:
                raise ValueError(f"{name} — {error}") from error
        missing = (set(item.get("variants", [])) | set(item.get("links", {}))) - marks
        check(not missing, f"{item['model']} — пропущены исполнения {missing}")
    mismatch = filenames ^ {path.name for path in ROOT.glob("*.xml")}
    check(not mismatch, f"Расхождения в списке файлов {mismatch}")
    entries = [entry for item in items for entry in item["xml"]]
    print(f"Проверено {len(filenames)} XML для {len(items)} позиций. Со схемами {drawings}.")
    print(f"Видов схем {sum(len(e.get('views', [])) for e in entries)}. "
          f"XML с Modbus {sum('modbus' in e for e in entries)}, "
          f"с адресами {sum(bool(e.get('registers')) for e in entries)}.")


if __name__ == "__main__":
    main()
