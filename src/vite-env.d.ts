/// <reference types="vite/client" />

declare module 'prismjs/components/*';

interface Window {
  kura: import('./types').KuraApi;
}
