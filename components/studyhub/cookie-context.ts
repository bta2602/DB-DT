'use client';

import { createContext } from 'react';
import type { CookieChoice } from '../../lib/studyhub/cookie-choice';

export const CookieChoiceContext = createContext<{
  choice: CookieChoice | null;
  choose: (next: CookieChoice) => void;
}>({ choice: null, choose: () => {} });
