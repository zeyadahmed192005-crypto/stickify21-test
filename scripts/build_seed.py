import csv
import json
import re
import os

project_root = r'c:\Users\zeyad\.gemini\antigravity\scratch\stickify21'
csv_path = r'D:\Stickers_Catalog\Stickers_Index.csv'
seed_js_path = os.path.join(project_root, 'src', 'data', 'seed.js')

with open(csv_path, 'r', encoding='utf-8-sig') as f:
    rows = list(csv.DictReader(f))

with open(seed_js_path, 'r', encoding='utf-8') as f:
    orig_seed = f.read()

# Extract demo products from baseline (up to bm-3)
start_prod = orig_seed.find('export const SEED_PRODUCTS = [') + len('export const SEED_PRODUCTS = [')
# Find the end of bm-3
bm3_idx = orig_seed.find("id: 'bm-3'")
if bm3_idx != -1:
    end_of_bm3 = orig_seed.find('}', bm3_idx)
    # find closing of that object
    closing_bracket = orig_seed.find('tags: [', bm3_idx)
    end_obj = orig_seed.find('}', closing_bracket)
    demo_products_raw = orig_seed[start_prod:end_obj+1].strip()
else:
    end_prod = orig_seed.find('export const SEED_SHOWCASE = [')
    rbracket = orig_seed.rfind('];', 0, end_prod)
    demo_products_raw = orig_seed[start_prod:rbracket].strip()

# Replace SKU ANM-01 in demo with ANM-DEMO so ANM-01 is uniquely the real sticker
demo_products_raw = demo_products_raw.replace("sku: 'ANM-01'", "sku: 'ANM-DEMO'")
demo_products_raw = demo_products_raw.replace("category: 'arabic'", "category: 'memes'")
demo_products_raw = demo_products_raw.replace("category: 'gym'", "category: 'sports'")
demo_products_raw = demo_products_raw.replace("category: 'gaming'", "category: 'anime'")

cat_info = {
    'MOV': ('movies', 'مسلسلات وأفلام', 'Movies & Series', 'film'),
    'ANM': ('anime', 'أنمي وكرتون', 'Anime & Cartoons', 'anime'),
    'MEM': ('memes', 'ميمز وعبارات ساخرة', 'Memes & Quotes', 'quote'),
    'STD': ('faculties', 'دراسة وتخرج', 'Study & Graduation', 'faculty'),
    'SPT': ('sports', 'رياضة وجيم وسيارات', 'Sports & Gym', 'fitness'),
    'TEC': ('tech', 'برمجة وتكنولوجيا', 'Tech & Coding', 'code'),
    'BOK': ('bookmarks', 'كتب وروايات', 'Books & Literature', 'bookmark'),
    'LOG': ('brand', 'شعار وهوية البراند', 'Brand Logos', 'brand'),
    'AST': ('aesthetic', 'فن وفينتدج', 'Aesthetic & Vintage', 'palette')
}

def clean_en_title(subcat, code, desc):
    en_words = re.findall(r'[A-Za-z0-9\'\-\.\&\!]+', desc)
    clean_words = []
    for w in en_words:
        w_clean = w.strip('.,()')
        if len(w_clean) > 1 and w_clean.lower() not in ['png', 'jpg']:
            clean_words.append(w_clean)
    en_phrase = ' '.join(clean_words[:5])
    sub = subcat.replace(' / ', ' - ')
    if en_phrase and not any(w.lower() in sub.lower() for w in clean_words):
        return f'{sub} ({en_phrase}) - {code}'
    return f'{sub} - {code}'

def make_tags(category_id, subcategory, code):
    tags = set()
    tags.add(code)
    for part in re.split(r'[/_&-]', subcategory):
        p = part.strip()
        if p and len(p) > 1:
            tags.add(p)
    cat_labels = {
        'movies': ['مسلسلات وأفلام', 'أفلام', 'سوبرهيروز'],
        'anime': ['أنمي', 'كرتون', 'مانجا'],
        'memes': ['ميمز', 'عبارات', 'ضحك', 'تريند'],
        'faculties': ['دراسة', 'هندسة', 'تخرج', 'كليات'],
        'sports': ['رياضة', 'جيم', 'سيارات', 'فتنس'],
        'tech': ['برمجة', 'كود', 'تكنولوجيا', 'ذكاء اصطناعي'],
        'bookmarks': ['فواصل كتب', 'كتب', 'روايات', 'قراءة'],
        'brand': ['شعار', 'لوجو', 'براند', 'Stickify'],
        'aesthetic': ['فن', 'فينتدج', 'جماليات', 'لوحات']
    }
    for l in cat_labels.get(category_id, []):
        tags.add(l)
    return sorted(list(tags))

new_products_js = []
for i, r in enumerate(rows):
    code = r['Code']
    pfx = code.split('-')[0]
    num = int(code.split('-')[1])
    cat_id, cat_ar, cat_en, icon = cat_info[pfx]
    is_bookmark = (pfx == 'BOK')
    prod_id = f'stk-{code.lower()}'
    name_ar = r['Visual_Description'].strip()
    name_en = clean_en_title(r['SubCategory'], code, name_ar)

    badge = ''
    badge_ar = ''
    badge_en = ''
    if num <= 3:
        badge = 'الأكثر طلباً'
        badge_ar = 'الأكثر طلباً'
        badge_en = 'Bestseller'
    elif num in [4, 5]:
        badge = 'جديد'
        badge_ar = 'جديد'
        badge_en = 'New'
    elif num in [6, 7]:
        badge = 'تصميم مميز'
        badge_ar = 'تصميم مميز'
        badge_en = 'Featured'

    desc_ar = 'فاصل كتب وروايات عالي الجودة مطبوع على ورق كوشيه مقوى بلمسة ناعمة وتصميم فريد.' if is_bookmark else 'استيكر فينيل عالي الجودة ومقاوم للماء والحرارة والخدش، بتصميم دقيق وألوان زاهية.'
    desc_en = f'{r["SubCategory"]} luxury bookmark ({code})' if is_bookmark else f'{r["SubCategory"]} waterproof vinyl sticker ({code})'
    price = 25 if is_bookmark else 35
    prod_type = 'bookmark' if is_bookmark else 'sticker'
    tags = make_tags(cat_id, r['SubCategory'], code)

    # Format as clean JS object
    js_obj = f"""  {{
    id: '{prod_id}',
    sku: '{code}',
    name: {json.dumps(name_ar, ensure_ascii=False)},
    nameAr: {json.dumps(name_ar, ensure_ascii=False)},
    nameEn: {json.dumps(name_en, ensure_ascii=False)},
    category: '{cat_id}',
    subCategory: {json.dumps(r['SubCategory'], ensure_ascii=False)},
    type: '{prod_type}',
    price: {price},
    finish: 'glossy',
    finishes: ['glossy', 'matte'],
    badge: '{badge}',
    badgeAr: '{badge_ar}',
    badgeEn: '{badge_en}',
    desc: {json.dumps(desc_ar, ensure_ascii=False)},
    descAr: {json.dumps(desc_ar, ensure_ascii=False)},
    descEn: {json.dumps(desc_en, ensure_ascii=False)},
    imageKey: '{code}',
    dateAdded: {100 + i},
    inStock: true,
    stockQuantity: 50,
    tags: {json.dumps(tags, ensure_ascii=False)}
  }}"""
    new_products_js.append(js_obj)

all_products_js = demo_products_raw + ',\n' + ',\n'.join(new_products_js)

categories_js = """export const SEED_CATEGORIES = [
  { id: 'movies', nameAr: 'مسلسلات وأفلام', nameEn: 'Movies & Series', iconKey: 'film', badge: 'الأكثر طلباً', badgeAr: 'الأكثر طلباً', badgeEn: 'Bestseller' },
  { id: 'anime', nameAr: 'أنمي وكرتون', nameEn: 'Anime & Cartoons', iconKey: 'anime', badge: 'مميز', badgeAr: 'مميز', badgeEn: 'Featured' },
  { id: 'memes', nameAr: 'ميمز وعبارات ساخرة', nameEn: 'Memes & Quotes', iconKey: 'quote', badge: 'تريند', badgeAr: 'تريند', badgeEn: 'Trending' },
  { id: 'faculties', nameAr: 'دراسة وتخرج', nameEn: 'Study & Graduation', iconKey: 'faculty' },
  { id: 'bookmarks', nameAr: 'كتب وروايات', nameEn: 'Books & Literature', iconKey: 'bookmark', badge: 'جديد', badgeAr: 'جديد', badgeEn: 'New' },
  { id: 'tech', nameAr: 'برمجة وتكنولوجيا', nameEn: 'Tech & Coding', iconKey: 'code' },
  { id: 'sports', nameAr: 'رياضة وجيم وسيارات', nameEn: 'Sports & Gym', iconKey: 'fitness' },
  { id: 'aesthetic', nameAr: 'فن وفينتدج', nameEn: 'Aesthetic & Vintage', iconKey: 'palette' },
  { id: 'brand', nameAr: 'شعار وهوية البراند', nameEn: 'Brand Logos', iconKey: 'brand', image: 'logo.jpg' }
];"""

coupons_start = orig_seed.find('export const SEED_COUPONS = [')
coupons_end = orig_seed.find('export const SEED_PRODUCTS = [')
coupons_js = orig_seed[coupons_start:coupons_end].strip()

showcase_start = orig_seed.find('export const SEED_SHOWCASE = [')
showcase_js = orig_seed[showcase_start:].strip()

final_file_content = f"""/**
 * STICKIFY 21 - Initial Seed Data
 * Pure clean copy without emojis or decorative glyphs.
 * Fully bilingual (Arabic & English) across all entities.
 * Includes complete 221 real stickers catalog across 9 visual categories.
 */
import {{ CONFIG }} from '../config/config.js';
import {{ imageSource }} from '../storefront/images.js';

{categories_js}

{coupons_js}

export const SEED_PRODUCTS = [
{all_products_js}
].map(product=>product.imageKey ? {{...product,image:imageSource(product)}} : product);

{showcase_js}
"""

with open(seed_js_path, 'w', encoding='utf-8') as f:
    f.write(final_file_content)

print(f'Successfully updated seed.js with {len(rows)} real stickers and demo items!')
