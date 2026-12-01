// 上の段（#bar）が1段に収まっているかを、中の部品の矩形から決める。DOM に頼らない（main.mjs の fitBar が使う）。
// 部品は縦の中央でそろうので、高さの違う部品は上の端がそろわない。そこで、いちばん上の段の下の端（いちばん小さい bottom）より
// 上の端が下にある部品があれば、2段目に回っているとみなす。
export function oneRow(rects) {
  const shown = rects.filter((rect) => rect.width > 0 && rect.height > 0)
  if (shown.length === 0) return true
  const firstBottom = Math.min(...shown.map((rect) => rect.bottom))
  return shown.every((rect) => rect.top < firstBottom)
}
