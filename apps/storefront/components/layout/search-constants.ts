export interface SearchSuggestionItem {
  readonly term: string;
  readonly category: string;
}

export interface SearchCategoryShortcut {
  readonly label: string;
  readonly path: string;
}

export const SEARCH_PLACEHOLDER = 'Search handcrafted jewelry, silk scarves, hair accents…';

export const TRENDING_SEARCH_SUGGESTIONS: readonly SearchSuggestionItem[] = [
  { term: 'Freshwater Pearls', category: 'Fine Jewelry' },
  { term: 'Mulberry Silk Scarves', category: 'Silk Scarves' },
  { term: 'Plush Velvet Bows', category: 'Hair Accents' },
  { term: 'Gold Vermeil Rings', category: 'Fine Jewelry' },
  { term: 'Quilted Crossbody Bags', category: 'Handbags' },
  { term: 'French Hair Claw Clips', category: 'Hair Accents' },
];

export const POPULAR_CATEGORY_SHORTCUTS: readonly SearchCategoryShortcut[] = [
  { label: 'Fine Jewelry', path: '/categories/fine-jewelry' },
  { label: 'Silk Scarves', path: '/categories/silk-scarves' },
  { label: 'Hair Accents', path: '/categories/hair-accents' },
  { label: 'Handbags', path: '/categories/handbags' },
];
