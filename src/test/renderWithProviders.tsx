import { render, type RenderOptions } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter, type MemoryRouterProps } from 'react-router-dom';

type Options = Omit<RenderOptions, 'wrapper'> & {
  route?: string;
  routerProps?: MemoryRouterProps;
};

export function renderWithProviders(
  ui: ReactElement,
  { route = '/', routerProps, ...options }: Options = {},
) {
  function Wrapper({ children }: { children: ReactNode }) {
    const tree = (
      <MemoryRouter initialEntries={routerProps?.initialEntries ?? [route]} {...routerProps}>
        {children}
      </MemoryRouter>
    );
    return tree;
  }

  return render(ui, { wrapper: Wrapper, ...options });
}
