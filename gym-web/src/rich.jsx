import { cloneElement } from 'react';
import { fill, template } from './text.js';

// t() for text with elements in it: "Read our <0>privacy policy</0>.", where 0 is the first of `elements`
export default function rich(key, elements, values = {}) {
  const parse = (text) => {
    const tag = /<(\d+)\/>|<(\d+)>([^]*?)<\/\2>/.exec(text);
    if (!tag) return fill(text, values);
    const [whole, alone, around, inside] = tag;
    return (
      <>
        {parse(text.slice(0, tag.index))}
        {alone ? elements[alone] : cloneElement(elements[around], undefined, parse(inside))}
        {parse(text.slice(tag.index + whole.length))}
      </>
    );
  };
  return parse(template(key, values.n));
}
