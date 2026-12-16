#!/usr/bin/env python3
"""
Generate authentic PNG scenes (TOEIC Part 1) and structured visual charts/tables/schedules/invoices
(TOEIC Part 3, 4, 7) for LMSPLUS TOEIC 700 E2E Demo.
Uses Pillow + Matplotlib with zero placeholder text and deterministic geometry per item.
"""
import argparse
import hashlib
import json
import math
import os
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


def is_valid_png(path: Path) -> bool:
    if not path.exists() or path.stat().st_size < 512:
        return False
    with open(path, "rb") as f:
        return f.read(8) == b"\x89PNG\r\n\x1a\n"


def load_font(size: int, bold: bool = False):
    candidates = (
        ["C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/arialbd.ttf", "C:/Windows/Fonts/calibrib.ttf"]
        if bold
        else ["C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/calibri.ttf"]
    )
    for c in candidates:
        if os.path.exists(c):
            try:
                return ImageFont.truetype(c, size)
            except Exception:
                pass
    return ImageFont.load_default()


PALETTES = [
    {"wall": "#F1F5F9", "floor": "#CBD5E1", "wood": "#A16207", "accent": "#2563EB", "shirt1": "#1D4ED8", "shirt2": "#0F766E", "sky": "#BAE6FD"},
    {"wall": "#FEFCE8", "floor": "#E7E5E4", "wood": "#854D0E", "accent": "#D97706", "shirt1": "#B45309", "shirt2": "#334155", "sky": "#E0F2FE"},
    {"wall": "#F8FAFC", "floor": "#D6D3D1", "wood": "#78350F", "accent": "#059669", "shirt1": "#047857", "shirt2": "#4F46E5", "sky": "#CCFBF1"},
    {"wall": "#EFF6FF", "floor": "#CBD5E1", "wood": "#92400E", "accent": "#DC2626", "shirt1": "#374151", "shirt2": "#0284C7", "sky": "#DBEAFE"},
]


def draw_person(draw: ImageDraw.ImageDraw, x: int, y: int, pose: str, shirt: str, facing: str = "right", scale: float = 1.0):
    s = scale
    skin = "#FDBA74"
    hair = "#1E293B"
    pants = "#1E293B"

    if pose in ("sit_desk", "sit_chair"):
        # Torso & head
        head_y = y - int(72 * s)
        draw.ellipse([x - int(13 * s), head_y - int(13 * s), x + int(13 * s), head_y + int(13 * s)], fill=skin, outline=hair, width=2)
        draw.arc([x - int(13 * s), head_y - int(14 * s), x + int(13 * s), head_y + int(2 * s)], 180, 360, fill=hair, width=5)
        # Torso
        draw.rounded_rectangle([x - int(15 * s), y - int(55 * s), x + int(15 * s), y - int(18 * s)], radius=int(6 * s), fill=shirt)
        # Bent legs
        dir_m = 1 if facing == "right" else -1
        draw.line([(x, y - int(20 * s)), (x + dir_m * int(24 * s), y - int(18 * s)), (x + dir_m * int(26 * s), y + int(12 * s))], fill=pants, width=max(5, int(8 * s)))
        # Arm reaching to desk
        draw.line([(x, y - int(48 * s)), (x + dir_m * int(26 * s), y - int(32 * s))], fill=shirt, width=max(4, int(6 * s)))
        draw.ellipse([x + dir_m * int(24 * s) - 4, y - int(32 * s) - 4, x + dir_m * int(24 * s) + 4, y - int(32 * s) + 4], fill=skin)
        return

    # Standing poses
    head_y = y - int(96 * s)
    draw.ellipse([x - int(13 * s), head_y - int(13 * s), x + int(13 * s), head_y + int(13 * s)], fill=skin, outline=hair, width=2)
    draw.arc([x - int(14 * s), head_y - int(14 * s), x + int(14 * s), head_y + int(4 * s)], 180, 360, fill=hair, width=5)
    # Torso
    draw.rounded_rectangle([x - int(16 * s), y - int(80 * s), x + int(16 * s), y - int(38 * s)], radius=int(6 * s), fill=shirt)

    dir_m = 1 if facing == "right" else -1
    if pose == "walk":
        draw.line([(x - int(5 * s), y - int(40 * s)), (x - int(16 * s), y)], fill=pants, width=max(5, int(8 * s)))
        draw.line([(x + int(5 * s), y - int(40 * s)), (x + int(18 * s), y)], fill=pants, width=max(5, int(8 * s)))
    else:
        draw.line([(x - int(7 * s), y - int(40 * s)), (x - int(8 * s), y)], fill=pants, width=max(5, int(8 * s)))
        draw.line([(x + int(7 * s), y - int(40 * s)), (x + int(8 * s), y)], fill=pants, width=max(5, int(8 * s)))

    if pose == "point_board":
        draw.line([(x + dir_m * int(10 * s), y - int(72 * s)), (x + dir_m * int(38 * s), y - int(88 * s))], fill=shirt, width=max(4, int(6 * s)))
        draw.line([(x - dir_m * int(10 * s), y - int(72 * s)), (x - dir_m * int(16 * s), y - int(48 * s))], fill=shirt, width=max(4, int(6 * s)))
    elif pose in ("arrange_docs", "serve_tray", "hold_clipboard"):
        draw.line([(x + dir_m * int(10 * s), y - int(72 * s)), (x + dir_m * int(30 * s), y - int(58 * s))], fill=shirt, width=max(4, int(6 * s)))
        draw.line([(x - dir_m * int(4 * s), y - int(72 * s)), (x + dir_m * int(22 * s), y - int(54 * s))], fill=shirt, width=max(4, int(6 * s)))
        if pose == "hold_clipboard":
            cx0, cx1 = sorted([x + dir_m * int(18 * s), x + dir_m * int(34 * s)])
            draw.rectangle([cx0, y - int(66 * s), cx1, y - int(48 * s)], fill="#92400E", outline="#451A03", width=2)
    elif pose == "carry_box":
        draw.line([(x, y - int(70 * s)), (x + dir_m * int(24 * s), y - int(58 * s))], fill=shirt, width=max(4, int(6 * s)))
        bx = x + dir_m * int(16 * s)
        draw.rectangle([bx - int(16 * s), y - int(72 * s), bx + int(16 * s), y - int(44 * s)], fill="#D97706", outline="#78350F", width=2)
    elif pose == "sweep":
        draw.line([(x, y - int(70 * s)), (x + dir_m * int(22 * s), y - int(52 * s))], fill=shirt, width=max(4, int(6 * s)))
        draw.line([(x + dir_m * int(14 * s), y - int(74 * s)), (x + dir_m * int(36 * s), y)], fill="#78350F", width=4)
        sx0, sx1 = sorted([x + dir_m * int(26 * s), x + dir_m * int(46 * s)])
        draw.rectangle([sx0, y - 6, sx1, y + 4], fill="#475569")
    else:
        draw.line([(x - int(14 * s), y - int(74 * s)), (x - int(20 * s), y - int(44 * s))], fill=shirt, width=max(4, int(6 * s)))
        draw.line([(x + int(14 * s), y - int(74 * s)), (x + int(20 * s), y - int(44 * s))], fill=shirt, width=max(4, int(6 * s)))


def draw_chair(draw: ImageDraw.ImageDraw, x: int, y: int, color: str = "#475569", facing: str = "right"):
    draw.rectangle([x - 16, y - 22, x + 16, y - 16], fill=color, outline="#1E293B", width=1)
    back_x = x - 14 if facing == "right" else x + 10
    draw.rectangle([back_x, y - 54, back_x + 4, y - 22], fill=color)
    draw.line([(x - 12, y - 16), (x - 12, y + 6)], fill="#1E293B", width=3)
    draw.line([(x + 12, y - 16), (x + 12, y + 6)], fill="#1E293B", width=3)


def draw_table(draw: ImageDraw.ImageDraw, x1: int, y1: int, x2: int, y2: int, wood: str):
    draw.rectangle([x1, y1, x2, y1 + 10], fill=wood, outline="#451A03", width=2)
    draw.rectangle([x1 + 12, y1 + 10, x1 + 20, y2], fill="#334155")
    draw.rectangle([x2 - 20, y1 + 10, x2 - 12, y2], fill="#334155")


def draw_laptop(draw: ImageDraw.ImageDraw, x: int, y: int):
    draw.polygon([(x - 20, y), (x + 20, y), (x + 24, y - 4), (x - 16, y - 4)], fill="#334155")
    draw.polygon([(x - 16, y - 4), (x + 18, y - 4), (x + 22, y - 28), (x - 12, y - 28)], fill="#1E293B", outline="#64748B", width=2)
    draw.polygon([(x - 10, y - 7), (x + 15, y - 7), (x + 18, y - 25), (x - 7, y - 25)], fill="#E0F2FE")


def draw_docs_stack(draw: ImageDraw.ImageDraw, x: int, y: int, count: int = 3):
    for i in range(count):
        oy = y - i * 4
        ox = x + (i % 2) * 3
        draw.rectangle([ox - 18, oy - 12, ox + 18, oy], fill="#FFFFFF", outline="#64748B", width=1)
        draw.line([(ox - 12, oy - 7), (ox + 12, oy - 7)], fill="#94A3B8", width=1)


def draw_plant(draw: ImageDraw.ImageDraw, x: int, y: int):
    draw.polygon([(x - 14, y - 28), (x + 14, y - 28), (x + 10, y), (x - 10, y)], fill="#B45309", outline="#78350F", width=2)
    for dx, dy in [(-14, -52), (0, -64), (14, -50), (-6, -44), (8, -46)]:
        draw.ellipse([x + dx - 10, y + dy - 8, x + dx + 10, y + dy + 8], fill="#15803D")


def render_part1_scene(spec: dict, out_path: Path):
    w, h = 640, 400
    scene = spec.get("scene", {})
    tpl = scene.get("template", "meeting_room")
    idx = int(hashlib.md5(spec["id"].encode()).hexdigest()[:8], 16)
    pal = PALETTES[idx % len(PALETTES)]
    is_outdoor = tpl in ("outdoor_street", "loading_dock", "train_platform")

    img = Image.new("RGB", (w, h), pal["wall"] if not is_outdoor else pal["sky"])
    draw = ImageDraw.Draw(img)

    horizon = 250
    if is_outdoor:
        # Sky + ground + building facade
        draw.rectangle([0, 0, w, horizon], fill=pal["sky"])
        draw.ellipse([510, 32, 575, 97], fill="#FDE047")
        draw.rectangle([0, horizon, w, h], fill="#94A3B8")
        # Background building
        draw.rectangle([30, 65, 290, horizon], fill="#E2E8F0", outline="#64748B", width=2)
        for wx in range(55, 260, 55):
            for wy in range(88, 200, 46):
                draw.rectangle([wx, wy, wx + 32, wy + 28], fill="#38BDF8", outline="#475569", width=1)
        # Sidewalk line
        draw.line([(0, horizon + 45), (w, horizon + 45)], fill="#64748B", width=2)
    else:
        # Interior room wall + floor + window
        draw.rectangle([0, 0, w, horizon], fill=pal["wall"])
        draw.rectangle([0, horizon, w, h], fill=pal["floor"])
        draw.line([(0, horizon), (w, horizon)], fill="#94A3B8", width=2)
        if scene.get("has_window", True):
            draw.rectangle([40, 38, 175, 165], fill=pal["sky"], outline="#64748B", width=4)
            draw.line([(107, 38), (107, 165)], fill="#64748B", width=3)
            draw.line([(40, 102), (175, 102)], fill="#64748B", width=3)

    # Whiteboard / screen / menu / flight board
    board = scene.get("board")
    if board == "whiteboard":
        draw.rectangle([235, 36, 470, 168], fill="#FFFFFF", outline="#475569", width=4)
        draw.line([(255, 68), (370, 68)], fill=pal["accent"], width=4)
        draw.line([(255, 92), (430, 92)], fill="#64748B", width=2)
        draw.rectangle([265, 110, 340, 150], fill="#DBEAFE", outline=pal["accent"], width=2)
        draw.rectangle([360, 118, 435, 150], fill="#DCFCE7", outline="#16A34A", width=2)
    elif board == "flight_board":
        draw.rectangle([220, 30, 470, 130], fill="#0F172A", outline="#475569", width=3)
        for r in range(3):
            ry = 46 + r * 26
            draw.rectangle([236, ry, 450, ry + 12], fill="#FACC15" if r == 0 else "#94A3B8")
    elif board == "menu_board":
        draw.rectangle([220, 35, 455, 138], fill="#1E293B", outline="#78350F", width=4)
        for r in range(4):
            ry = 50 + r * 20
            draw.line([(240, ry), (410, ry)], fill="#F8FAFC", width=2)

    # Furniture & warehouse racks
    for furn in scene.get("furniture", []):
        ftype = furn.get("type")
        fx = furn.get("x", 320)
        fy = furn.get("y", 290)
        if ftype == "table":
            draw_table(draw, fx - furn.get("half_w", 95), fy - 42, fx + furn.get("half_w", 95), fy + 16, pal["wood"])
        elif ftype == "chair":
            draw_chair(draw, fx, fy + 10, furn.get("color", "#475569"), furn.get("facing", "right"))
        elif ftype == "rack":
            draw.rectangle([fx - 55, fy - 165, fx + 55, fy + 5], fill=None, outline="#334155", width=4)
            for sy in [fy - 120, fy - 75, fy - 30]:
                draw.line([(fx - 55, sy), (fx + 55, sy)], fill="#475569", width=4)
                draw.rectangle([fx - 45, sy - 28, fx - 12, sy], fill="#D97706", outline="#78350F", width=1)
                draw.rectangle([fx + 2, sy - 24, fx + 40, sy], fill="#B45309", outline="#78350F", width=1)
        elif ftype == "counter":
            draw.rectangle([fx - 90, fy - 48, fx + 90, fy + 12], fill=pal["wood"], outline="#451A03", width=2)
            draw.rectangle([fx - 94, fy - 54, fx + 94, fy - 45], fill="#F8FAFC", outline="#64748B", width=1)
        elif ftype == "bench":
            draw.rectangle([fx - 75, fy - 18, fx + 75, fy - 8], fill="#78350F", outline="#451A03", width=2)
            draw.rectangle([fx - 75, fy - 38, fx + 75, fy - 24], fill="#92400E")
            draw.line([(fx - 60, fy - 8), (fx - 60, fy + 12)], fill="#334155", width=4)
            draw.line([(fx + 60, fy - 8), (fx + 60, fy + 12)], fill="#334155", width=4)
        elif ftype == "car":
            draw.rounded_rectangle([fx - 65, fy - 36, fx + 65, fy - 4], radius=10, fill="#3B82F6", outline="#1E3A8A", width=2)
            draw.polygon([(fx - 38, fy - 36), (fx - 20, fy - 62), (fx + 24, fy - 62), (fx + 44, fy - 36)], fill="#60A5FA", outline="#1E3A8A", width=2)
            draw.ellipse([fx - 46, fy - 14, fx - 22, fy + 10], fill="#0F172A")
            draw.ellipse([fx + 22, fy - 14, fx + 46, fy + 10], fill="#0F172A")

    # Props
    for prop in scene.get("props", []):
        ptype = prop.get("type")
        px, py = prop.get("x", 320), prop.get("y", 248)
        if ptype == "laptop":
            draw_laptop(draw, px, py)
        elif ptype == "docs":
            draw_docs_stack(draw, px, py, prop.get("count", 3))
        elif ptype == "plant":
            draw_plant(draw, px, py)
        elif ptype == "boxes":
            for b in range(prop.get("count", 3)):
                draw.rectangle([px - 22 + (b % 2) * 26, py - 24 - (b // 2) * 24, px + 4 + (b % 2) * 26, py - (b // 2) * 24], fill="#D97706", outline="#78350F", width=2)
        elif ptype == "luggage":
            draw.rounded_rectangle([px - 16, py - 44, px + 16, py], radius=4, fill="#1E293B", outline="#475569", width=2)
            draw.line([(px, py - 44), (px, py - 66)], fill="#94A3B8", width=3)
            draw.line([(px - 8, py - 66), (px + 8, py - 66)], fill="#0F172A", width=3)
        elif ptype == "coffee_machine":
            draw.rectangle([px - 22, py - 48, px + 22, py], fill="#334155", outline="#0F172A", width=2)
            draw.rectangle([px - 10, py - 18, px + 10, py], fill="#CBD5E1")
        elif ptype == "cup":
            draw.rectangle([px - 6, py - 14, px + 6, py], fill="#FFFFFF", outline="#475569", width=1)
        elif ptype == "ladder":
            draw.line([(px - 15, py), (px + 5, py - 125)], fill="#64748B", width=4)
            draw.line([(px + 15, py), (px + 25, py - 125)], fill="#64748B", width=4)
            for ry in range(20, 115, 22):
                draw.line([(px - 12 + ry * 0.16, py - ry), (px + 16 + ry * 0.08, py - ry)], fill="#475569", width=3)
        elif ptype == "cart":
            draw.rectangle([px - 28, py - 32, px + 28, py - 10], fill="#64748B", outline="#334155", width=2)
            draw.line([(px + 28, py - 32), (px + 36, py - 56)], fill="#334155", width=3)
            draw.ellipse([px - 24, py - 10, px - 12, py + 2], fill="#0F172A")
            draw.ellipse([px + 12, py - 10, px + 24, py + 2], fill="#0F172A")
        elif ptype == "bicycle":
            draw.ellipse([px - 36, py - 26, px - 10, py], outline="#0F172A", width=3)
            draw.ellipse([px + 10, py - 26, px + 36, py], outline="#0F172A", width=3)
            draw.line([(px - 23, py - 13), (px, py - 34), (px + 23, py - 13)], fill=pal["accent"], width=3)
        elif ptype == "printer":
            draw.rectangle([px - 24, py - 36, px + 24, py], fill="#E2E8F0", outline="#475569", width=2)
            draw.rectangle([px - 16, py - 46, px + 16, py - 36], fill="#FFFFFF", outline="#94A3B8", width=1)

    # Actors
    for i, actor in enumerate(scene.get("actors", [])):
        shirt = pal["shirt1"] if i % 2 == 0 else pal["shirt2"]
        draw_person(
            draw,
            actor.get("x", 280),
            actor.get("y", 300),
            actor.get("pose", "stand"),
            shirt,
            actor.get("facing", "right"),
            actor.get("scale", 1.0),
        )

    # Subtle bottom-right scene code stamp (neutral, gives no answer hint)
    font_small = load_font(12, bold=False)
    draw.rectangle([w - 115, h - 26, w - 10, h - 8], fill="#0F172A")
    draw.text((w - 107, h - 23), spec["id"], fill="#F8FAFC", font=font_small)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG", optimize=True)


def render_graphic(spec: dict, out_path: Path):
    g = spec.get("graphic", {})
    gtype = g.get("type", "table")
    out_path.parent.mkdir(parents=True, exist_ok=True)

    if gtype in ("bar_chart", "line_chart"):
        fig, ax = plt.subplots(figsize=(7.6, 4.4), dpi=120)
        labels = g["labels"]
        series = g["series"]
        if gtype == "bar_chart":
            x = range(len(labels))
            width = 0.72 / max(1, len(series))
            colors = ["#2563EB", "#0F766E", "#D97706", "#475569"]
            for s_idx, s in enumerate(series):
                offsets = [i + (s_idx - (len(series) - 1) / 2) * width for i in x]
                bars = ax.bar(offsets, s["values"], width=width * 0.9, label=s["name"], color=colors[s_idx % len(colors)])
                for b in bars:
                    val = b.get_height()
                    ax.text(b.get_x() + b.get_width() / 2, val, f"{val}", ha="center", va="bottom", fontsize=8)
            ax.set_xticks(list(x))
            ax.set_xticklabels(labels, fontsize=9)
        else:
            colors = ["#2563EB", "#DC2626", "#059669"]
            for s_idx, s in enumerate(series):
                ax.plot(labels, s["values"], marker="o", linewidth=2.2, label=s["name"], color=colors[s_idx % len(colors)])
                for lx, lv in zip(labels, s["values"]):
                    ax.annotate(f"{lv}", (lx, lv), textcoords="offset points", xytext=(0, 6), ha="center", fontsize=8)
        ax.set_title(g.get("title", ""), fontsize=12, fontweight="bold", pad=12, color="#0F172A")
        if g.get("ylabel"):
            ax.set_ylabel(g["ylabel"], fontsize=9, color="#334155")
        ax.grid(axis="y", linestyle="--", alpha=0.4)
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        if len(series) > 1:
            ax.legend(frameon=False, fontsize=9)
        fig.tight_layout()
        fig.savefig(out_path, format="PNG")
        plt.close(fig)
        return

    if gtype == "pie_chart":
        fig, ax = plt.subplots(figsize=(6.8, 4.4), dpi=120)
        colors = ["#2563EB", "#0EA5E9", "#10B981", "#F59E0B", "#64748B"]
        ax.pie(g["values"], labels=g["labels"], autopct="%1.0f%%", startangle=140, colors=colors[: len(g["labels"])], textprops={"fontsize": 9})
        ax.set_title(g.get("title", ""), fontsize=12, fontweight="bold", pad=10, color="#0F172A")
        fig.tight_layout()
        fig.savefig(out_path, format="PNG")
        plt.close(fig)
        return

    # Crisp PIL card rendering for tables, schedules, invoices, maps, coupons
    w, h = 760, 440
    img = Image.new("RGB", (w, h), "#FFFFFF")
    draw = ImageDraw.Draw(img)
    f_title = load_font(20, bold=True)
    f_sub = load_font(14, bold=False)
    f_head = load_font(14, bold=True)
    f_cell = load_font(14, bold=False)

    # Top header banner
    draw.rectangle([0, 0, w, 66], fill="#0F172A")
    draw.text((24, 14), g.get("title", "Information Summary"), fill="#FFFFFF", font=f_title)
    if g.get("subtitle"):
        draw.text((24, 41), g["subtitle"], fill="#CBD5E1", font=f_sub)

    if gtype in ("table", "schedule", "invoice"):
        headers = g.get("headers", [])
        rows = g.get("rows", [])
        cols = max(1, len(headers))
        left, right = 24, w - 24
        col_w = (right - left) // cols
        top = 86
        row_h = min(48, max(34, (h - 140) // max(1, len(rows) + 1)))

        # Header row
        draw.rectangle([left, top, right, top + row_h], fill="#E2E8F0", outline="#CBD5E1", width=1)
        for c_i, hd in enumerate(headers):
            draw.text((left + c_i * col_w + 10, top + 9), str(hd), fill="#0F172A", font=f_head)

        for r_i, row in enumerate(rows):
            ry = top + (r_i + 1) * row_h
            bg = "#EFF6FF" if r_i == g.get("highlight_row") else ("#F8FAFC" if r_i % 2 == 1 else "#FFFFFF")
            draw.rectangle([left, ry, right, ry + row_h], fill=bg, outline="#E2E8F0", width=1)
            for c_i, val in enumerate(row):
                draw.text((left + c_i * col_w + 10, ry + 9), str(val), fill="#1E293B", font=f_cell)

        if g.get("footnote"):
            draw.text((24, h - 38), g["footnote"], fill="#475569", font=f_sub)

    elif gtype == "map":
        # Floor plan / exhibition hall map
        draw.rectangle([24, 86, w - 24, h - 48], fill="#F8FAFC", outline="#94A3B8", width=2)
        for box in g.get("boxes", []):
            bx1, by1, bx2, by2 = box["rect"]
            bg = "#DBEAFE" if box.get("highlight") else "#FFFFFF"
            draw.rectangle([bx1, by1, bx2, by2], fill=bg, outline="#334155", width=2)
            draw.text((bx1 + 10, by1 + 10), box["label"], fill="#0F172A", font=f_head)
            if box.get("sub"):
                draw.text((bx1 + 10, by1 + 32), box["sub"], fill="#475569", font=f_sub)
        if g.get("footnote"):
            draw.text((24, h - 34), g["footnote"], fill="#475569", font=f_sub)

    img.save(out_path, format="PNG", optimize=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    manifest_path = Path(args.manifest)
    if not manifest_path.exists():
        print(f"Manifest not found: {manifest_path}", file=sys.stderr)
        sys.exit(1)

    with open(manifest_path, "r", encoding="utf-8") as f:
        items = json.load(f)

    generated = 0
    skipped = 0
    for item in items:
        out_path = Path(item["outPath"])
        if not args.force and is_valid_png(out_path):
            skipped += 1
            continue
        if item.get("kind") == "scene":
            render_part1_scene(item, out_path)
        else:
            render_graphic(item, out_path)
        generated += 1

    print(f"[generateMediaAssets] total={len(items)}, generated={generated}, skipped={skipped}")


if __name__ == "__main__":
    main()
