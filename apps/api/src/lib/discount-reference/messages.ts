import type { AdminLanguage } from "../admin-error-i18n/languages"
import type { VendorLanguage } from "../vendor-error-i18n/languages"
import type { DiscountHistoryGap } from "./types"

export type DiscountMessageLanguage = VendorLanguage | AdminLanguage | "en"

type DiscountHistoryTexts = {
  intro: string
  // {product}, {days}, {date}
  item: string
  // {count}
  more: string
}

// Written by hand per language; the item line avoids plural forms so the day
// count never needs a grammatical number.
const TEXTS: Record<DiscountMessageLanguage, DiscountHistoryTexts> = {
  en: {
    intro:
      "This discount cannot be saved yet: a product needs a tracked price on each of the 10 days before its discount starts.",
    item: "{product}: missing days {days}, earliest start {date}",
    more: "Other products: {count}",
  },
  tr: {
    intro:
      "Bu indirim henüz kaydedilemez: ürünün indirim başlangıcından önceki 10 günün her birinde kayıtlı fiyatı olmalıdır.",
    item: "{product}: eksik gün {days}, en erken başlangıç {date}",
    more: "Diğer ürünler: {count}",
  },
  ar: {
    intro:
      "لا يمكن حفظ هذا الخصم بعد: يجب أن يكون للمنتج سعر مسجّل في كل يوم من الأيام العشرة التي تسبق بدء الخصم.",
    item: "{product}: الأيام الناقصة {days}، أقرب موعد للبدء {date}",
    more: "منتجات أخرى: {count}",
  },
  bg: {
    intro:
      "Тази отстъпка все още не може да бъде запазена: продуктът трябва да има записана цена за всеки от 10-те дни преди началото на отстъпката.",
    item: "{product}: липсващи дни {days}, най-ранно начало {date}",
    more: "Други продукти: {count}",
  },
  bs: {
    intro:
      "Ovaj popust se još ne može sačuvati: proizvod mora imati zabilježenu cijenu za svaki od 10 dana prije početka popusta.",
    item: "{product}: nedostajući dani {days}, najraniji početak {date}",
    more: "Ostali proizvodi: {count}",
  },
  cs: {
    intro:
      "Tuto slevu zatím nelze uložit: produkt musí mít zaznamenanou cenu za každý z 10 dní před začátkem slevy.",
    item: "{product}: chybějící dny {days}, nejdřívější začátek {date}",
    more: "Další produkty: {count}",
  },
  de: {
    intro:
      "Dieser Rabatt kann noch nicht gespeichert werden: Für ein Produkt muss an jedem der 10 Tage vor Rabattbeginn ein erfasster Preis vorliegen.",
    item: "{product}: fehlende Tage {days}, frühester Beginn {date}",
    more: "Weitere Produkte: {count}",
  },
  el: {
    intro:
      "Αυτή η έκπτωση δεν μπορεί ακόμη να αποθηκευτεί: το προϊόν πρέπει να έχει καταγεγραμμένη τιμή για καθεμία από τις 10 ημέρες πριν από την έναρξη της έκπτωσης.",
    item: "{product}: ημέρες που λείπουν {days}, νωρίτερη έναρξη {date}",
    more: "Άλλα προϊόντα: {count}",
  },
  es: {
    intro:
      "Este descuento aún no se puede guardar: el producto debe tener un precio registrado en cada uno de los 10 días anteriores al inicio del descuento.",
    item: "{product}: días faltantes {days}, inicio más temprano {date}",
    more: "Otros productos: {count}",
  },
  fa: {
    intro:
      "این تخفیف هنوز قابل ذخیره نیست: محصول باید در هر یک از 10 روز پیش از شروع تخفیف قیمت ثبت‌شده داشته باشد.",
    item: "{product}: روزهای ثبت‌نشده {days}، زودترین تاریخ شروع {date}",
    more: "محصولات دیگر: {count}",
  },
  fr: {
    intro:
      "Cette remise ne peut pas encore être enregistrée : le produit doit avoir un prix enregistré pour chacun des 10 jours précédant le début de la remise.",
    item: "{product} : jours manquants {days}, début au plus tôt le {date}",
    more: "Autres produits : {count}",
  },
  he: {
    intro:
      "עדיין לא ניתן לשמור את ההנחה: למוצר חייב להיות מחיר מתועד בכל אחד מ-10 הימים שלפני תחילת ההנחה.",
    item: "{product}: ימים חסרים {days}, תחילה מוקדמת ביותר {date}",
    more: "מוצרים נוספים: {count}",
  },
  hu: {
    intro:
      "Ez a kedvezmény még nem menthető: a terméknek a kedvezmény kezdete előtti 10 nap mindegyikén rögzített árral kell rendelkeznie.",
    item: "{product}: hiányzó napok {days}, legkorábbi kezdés {date}",
    more: "További termékek: {count}",
  },
  id: {
    intro:
      "Diskon ini belum dapat disimpan: produk harus memiliki harga tercatat pada setiap hari dalam 10 hari sebelum diskon dimulai.",
    item: "{product}: hari yang kurang {days}, mulai paling cepat {date}",
    more: "Produk lainnya: {count}",
  },
  it: {
    intro:
      "Questo sconto non può ancora essere salvato: il prodotto deve avere un prezzo registrato in ciascuno dei 10 giorni precedenti l'inizio dello sconto.",
    item: "{product}: giorni mancanti {days}, inizio non prima del {date}",
    more: "Altri prodotti: {count}",
  },
  ja: {
    intro: "この割引はまだ保存できません。割引開始前の10日間すべてについて、商品の価格記録が必要です。",
    item: "{product}：不足日数 {days}、最短開始日 {date}",
    more: "その他の商品：{count}",
  },
  ko: {
    intro: "이 할인은 아직 저장할 수 없습니다. 할인 시작 전 10일 동안 매일 상품 가격이 기록되어 있어야 합니다.",
    item: "{product}: 누락된 일수 {days}, 가장 빠른 시작일 {date}",
    more: "기타 상품: {count}",
  },
  lt: {
    intro:
      "Šios nuolaidos dar negalima išsaugoti: prekė turi turėti užfiksuotą kainą kiekvieną iš 10 dienų iki nuolaidos pradžios.",
    item: "{product}: trūksta dienų {days}, anksčiausia pradžia {date}",
    more: "Kitos prekės: {count}",
  },
  mk: {
    intro:
      "Овој попуст сè уште не може да се зачува: производот мора да има евидентирана цена за секој од 10-те дена пред почетокот на попустот.",
    item: "{product}: дена што недостасуваат {days}, најран почеток {date}",
    more: "Други производи: {count}",
  },
  mn: {
    intro:
      "Энэ хөнгөлөлтийг одоогоор хадгалах боломжгүй: бүтээгдэхүүн хөнгөлөлт эхлэхээс өмнөх 10 хоног бүрт бүртгэгдсэн үнэтэй байх ёстой.",
    item: "{product}: дутуу хоног {days}, хамгийн эрт эхлэх огноо {date}",
    more: "Бусад бүтээгдэхүүн: {count}",
  },
  nl: {
    intro:
      "Deze korting kan nog niet worden opgeslagen: een product moet op elk van de 10 dagen vóór de start van de korting een geregistreerde prijs hebben.",
    item: "{product}: ontbrekende dagen {days}, vroegste start {date}",
    more: "Overige producten: {count}",
  },
  pl: {
    intro:
      "Tego rabatu nie można jeszcze zapisać: produkt musi mieć zarejestrowaną cenę w każdym z 10 dni przed rozpoczęciem rabatu.",
    item: "{product}: brakujące dni {days}, najwcześniejszy start {date}",
    more: "Pozostałe produkty: {count}",
  },
  ptBR: {
    intro:
      "Este desconto ainda não pode ser salvo: o produto precisa ter um preço registrado em cada um dos 10 dias anteriores ao início do desconto.",
    item: "{product}: dias faltantes {days}, início mais cedo em {date}",
    more: "Outros produtos: {count}",
  },
  ptPT: {
    intro:
      "Este desconto ainda não pode ser guardado: o produto tem de ter um preço registado em cada um dos 10 dias anteriores ao início do desconto.",
    item: "{product}: dias em falta {days}, início mais cedo a {date}",
    more: "Outros produtos: {count}",
  },
  ro: {
    intro:
      "Această reducere nu poate fi salvată încă: produsul trebuie să aibă un preț înregistrat în fiecare dintre cele 10 zile dinaintea începerii reducerii.",
    item: "{product}: zile lipsă {days}, cel mai devreme începe pe {date}",
    more: "Alte produse: {count}",
  },
  ru: {
    intro:
      "Эту скидку пока нельзя сохранить: у товара должна быть зафиксированная цена за каждый из 10 дней до начала скидки.",
    item: "{product}: недостающих дней {days}, самое раннее начало {date}",
    more: "Другие товары: {count}",
  },
  th: {
    intro: "ยังไม่สามารถบันทึกส่วนลดนี้ได้: สินค้าต้องมีราคาที่บันทึกไว้ครบทุกวันในช่วง 10 วันก่อนเริ่มส่วนลด",
    item: "{product}: วันที่ขาด {days} วัน, เริ่มได้เร็วที่สุด {date}",
    more: "สินค้าอื่น: {count}",
  },
  uk: {
    intro:
      "Цю знижку поки не можна зберегти: товар повинен мати зафіксовану ціну за кожен із 10 днів до початку знижки.",
    item: "{product}: днів бракує {days}, найраніший початок {date}",
    more: "Інші товари: {count}",
  },
  vi: {
    intro:
      "Chưa thể lưu giảm giá này: sản phẩm phải có giá được ghi nhận cho mỗi ngày trong 10 ngày trước khi giảm giá bắt đầu.",
    item: "{product}: số ngày còn thiếu {days}, ngày bắt đầu sớm nhất {date}",
    more: "Sản phẩm khác: {count}",
  },
  zhCN: {
    intro: "此折扣暂时无法保存：商品在折扣开始前的10天内每天都必须有价格记录。",
    item: "{product}：缺少天数 {days}，最早开始日期 {date}",
    more: "其他商品：{count}",
  },
  zhTW: {
    intro: "此折扣暫時無法儲存：商品在折扣開始前的10天內每天都必須有價格紀錄。",
    item: "{product}：缺少天數 {days}，最早開始日期 {date}",
    more: "其他商品：{count}",
  },
}

const MAX_LISTED_PRODUCTS = 10

// The panels' language codes are i18next ones (ptBR, zhCN); Intl wants BCP 47.
function intlLocale(language: DiscountMessageLanguage): string {
  return language.replace(/^([a-z]{2})([A-Z]{2})$/, "$1-$2")
}

function formatDay(day: string, language: DiscountMessageLanguage): string {
  // Gregorian with Latin digits in every language, as the panels show dates:
  // fa and th would otherwise default to the Solar Hijri / Buddhist calendar.
  return new Intl.DateTimeFormat(intlLocale(language), {
    calendar: "gregory",
    numberingSystem: "latn",
    timeZone: "UTC",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(new Date(`${day}T00:00:00.000Z`))
}

export function formatDiscountHistoryMessage(
  gaps: readonly DiscountHistoryGap[],
  language: DiscountMessageLanguage
): string {
  const texts = TEXTS[language]
  // The title goes in last and through a function, so a "{date}" or "$&" in
  // a product name stays literal.
  const lines = gaps.slice(0, MAX_LISTED_PRODUCTS).map((gap) =>
    texts.item
      .replace("{days}", String(gap.missing_days))
      .replace("{date}", () => formatDay(gap.earliest_start_date, language))
      .replace("{product}", () => gap.product_title)
  )
  if (gaps.length > MAX_LISTED_PRODUCTS) {
    lines.push(texts.more.replace("{count}", String(gaps.length - MAX_LISTED_PRODUCTS)))
  }
  return [texts.intro, ...lines].join("\n")
}
