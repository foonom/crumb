import type { ComponentContext, ComponentInstance, HandlerContext, JsonValue } from '@crumb/core';

export const handlers = {
  recordVisit(ctx: HandlerContext): void {
    ctx.vars.trust = Number(ctx.vars.trust ?? 0) + 1;
  },
};

function readMode(props: JsonValue): string {
  if (
    props &&
    typeof props === 'object' &&
    !Array.isArray(props) &&
    typeof props.mode === 'string'
  ) {
    return props.mode;
  }
  return 'view';
}

export const components = {
  inventory: {
    render(props: JsonValue, ctx: ComponentContext): ComponentInstance {
      const element = document.createElement('section');
      element.className = 'inventory';
      element.textContent = `Inventory (${readMode(props)})`;

      const done = document.createElement('button');
      done.type = 'button';
      done.textContent = 'Close';
      done.addEventListener('click', () => ctx.done());
      element.append(done);

      return {
        element,
        destroy: () => element.remove(),
      };
    },
  },
};
