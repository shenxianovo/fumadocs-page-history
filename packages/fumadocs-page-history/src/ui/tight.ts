import { isValidElement, type ReactNode } from 'react';

/** The compiler keeps one paragraph for remarkStructure. Render its inline children in the li. */
export function GitChangeTight({ children }: { children?: ReactNode }) {
  let paragraph = children;
  if (Array.isArray(children)) {
    const elements = children.filter((child) => typeof child !== 'string' || child.trim() !== '');
    if (elements.length !== 1) return children;
    [paragraph] = elements;
  }
  return isValidElement<{ children?: ReactNode }>(paragraph) ? paragraph.props.children : children;
}
