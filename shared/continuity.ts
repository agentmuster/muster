export type Finding = {label: string; detail: string; state: 'confirmed' | 'changed' | 'unknown'; url?: string};
export type Checkout = {branch: string; revision: string; files: string[]; stamp: string; repo: string};
export type Review = {
  at: number;
  checkout: Checkout;
  previous?: string;
  links: string[];
  reader: boolean;
  facts: Finding[];
  next: string;
  version: string;
};
