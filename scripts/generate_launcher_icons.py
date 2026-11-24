import os
from PIL import Image, ImageDraw

base_dir = r'frontend/mobile'
assets_dir = os.path.join(base_dir, 'assets')
res_dir = os.path.join(base_dir, 'android', 'app', 'src', 'main', 'res')

logo_path = os.path.join(assets_dir, 'raftar-flow-logo.png')
logo = Image.open(logo_path).convert('RGBA')

# Bounding box of mark in logo is (2, 0, 189, 150)
mark = logo.crop((2, 0, 189, 150))
mw, mh = mark.size

def generate_icon(size, is_round=False, is_foreground=False, bg_color=(255, 255, 255, 255)):
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)

    if not is_foreground:
        if is_round:
            draw.ellipse((0, 0, size - 1, size - 1), fill=bg_color)
        else:
            draw.rectangle((0, 0, size, size), fill=bg_color)

    # For adaptive foreground (108dp canvas with 66dp safe zone circle):
    # safe zone circle diameter is 66/108 = 61.1% of canvas.
    # To keep mark completely within this circle:
    if is_foreground:
        target_w = int(size * 0.46)
        target_h = int(size * 0.38)
    elif is_round:
        target_w = int(size * 0.62)
        target_h = int(size * 0.50)
    else:  # square ic_launcher
        target_w = int(size * 0.66)
        target_h = int(size * 0.54)

    ratio = min(target_w / mw, target_h / mh)
    new_w = max(1, int(mw * ratio))
    new_h = max(1, int(mh * ratio))

    resized_mark = mark.resize((new_w, new_h), Image.Resampling.LANCZOS)
    x = (size - new_w) // 2
    y = (size - new_h) // 2
    canvas.paste(resized_mark, (x, y), resized_mark)
    return canvas

# 1. Generate Expo assets
icon_1024 = generate_icon(1024, is_round=False)
icon_1024.save(os.path.join(assets_dir, 'icon.png'), 'PNG')
print('Saved icon.png')

adaptive_1024 = generate_icon(1024, is_foreground=True)
adaptive_1024.save(os.path.join(assets_dir, 'adaptive-icon.png'), 'PNG')
print('Saved adaptive-icon.png')

# 2. Densities for Android mipmap
densities = {
    'mipmap-mdpi': {'launcher': 48, 'foreground': 108},
    'mipmap-hdpi': {'launcher': 72, 'foreground': 162},
    'mipmap-xhdpi': {'launcher': 96, 'foreground': 216},
    'mipmap-xxhdpi': {'launcher': 144, 'foreground': 324},
    'mipmap-xxxhdpi': {'launcher': 192, 'foreground': 432},
}

for folder, sizes in densities.items():
    target_folder = os.path.join(res_dir, folder)
    os.makedirs(target_folder, exist_ok=True)

    # ic_launcher.png (square)
    l_size = sizes['launcher']
    ic_l = generate_icon(l_size, is_round=False)
    ic_l.save(os.path.join(target_folder, 'ic_launcher.png'), 'PNG')

    # ic_launcher_round.png (circle)
    ic_r = generate_icon(l_size, is_round=True)
    ic_r.save(os.path.join(target_folder, 'ic_launcher_round.png'), 'PNG')

    # ic_launcher_foreground.png (adaptive foreground)
    fg_size = sizes['foreground']
    ic_fg = generate_icon(fg_size, is_foreground=True)
    ic_fg.save(os.path.join(target_folder, 'ic_launcher_foreground.png'), 'PNG')

    print(f'Generated {folder}: launcher={l_size}x{l_size}, foreground={fg_size}x{fg_size}')

# 3. Create colors.xml with ic_launcher_background
values_dir = os.path.join(res_dir, 'values')
colors_xml = os.path.join(values_dir, 'colors.xml')
colors_content = '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#FFFFFF</color>\n</resources>\n'
with open(colors_xml, 'w', encoding='utf-8') as f:
    f.write(colors_content)
print('Saved colors.xml')

# 4. Create mipmap-anydpi-v26 for adaptive icons
anydpi_dir = os.path.join(res_dir, 'mipmap-anydpi-v26')
os.makedirs(anydpi_dir, exist_ok=True)

adaptive_xml_content = '<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/ic_launcher_background"/>\n    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n</adaptive-icon>\n'

with open(os.path.join(anydpi_dir, 'ic_launcher.xml'), 'w', encoding='utf-8') as f:
    f.write(adaptive_xml_content)

with open(os.path.join(anydpi_dir, 'ic_launcher_round.xml'), 'w', encoding='utf-8') as f:
    f.write(adaptive_xml_content)

print('Saved mipmap-anydpi-v26 adaptive icon XMLs')
