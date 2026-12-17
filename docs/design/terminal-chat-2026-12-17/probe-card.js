// The card's text and choice rows with the style rules that decide their color, weight and corners (Q.51 review).
() => [...document.querySelectorAll('.askbox .askbody > *, .askbox .askbody > * > *, .askbox .opts button')].slice(0, 14).map((el) => {
  const cs = getComputedStyle(el);
  return `${el.tagName}.${el.className} color=${cs.color} weight=${cs.fontWeight} size=${cs.fontSize} radius=${cs.borderRadius} opacity=${cs.opacity} :: ${el.textContent.trim().slice(0, 30)}`;
})
