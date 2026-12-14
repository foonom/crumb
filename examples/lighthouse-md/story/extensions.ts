import type { ComponentContext, ComponentInstance, HandlerContext, JsonValue } from '@crumb/core';

export const handlers = {
  rememberKindness(ctx: HandlerContext): void {
    ctx.vars.trust = Number(ctx.vars.trust ?? 0) + 1;
  },
};

function labelOf(props: JsonValue): string {
  if (
    props &&
    typeof props === 'object' &&
    !Array.isArray(props) &&
    typeof props.label === 'string'
  ) {
    return props.label;
  }
  return 'The lamp';
}

const STEPS = ['Fill the reservoir', 'Trim the wick', 'Strike the match'] as const;

/**
 * A small in-story puzzle: the reader restores the lamp in the right order,
 * then opens the shutters. It mutates story state and calls done(), exercising
 * the custom-component contract.
 */
export const components = {
  lantern: {
    render(props: JsonValue, ctx: ComponentContext): ComponentInstance {
      const panel = document.createElement('section');
      panel.className = 'lantern-panel';
      panel.dataset.lantern = 'true';
      panel.setAttribute('aria-labelledby', 'lantern-title');

      const title = document.createElement('h3');
      title.id = 'lantern-title';
      title.className = 'lantern-title';
      title.textContent = labelOf(props);

      const status = document.createElement('p');
      status.className = 'lantern-status';
      status.dataset.lanternStatus = 'true';
      status.setAttribute('aria-live', 'polite');
      status.textContent = 'The reservoir is dry. The wick is cold.';

      const controls = document.createElement('div');
      controls.className = 'lantern-controls';

      let step = 0;
      let finished = false;

      const done = document.createElement('button');
      done.type = 'button';
      done.className = 'lantern-done';
      done.dataset.lanternDone = 'true';
      done.textContent = 'Open the shutters';
      done.hidden = true;
      done.addEventListener('click', () => {
        if (!finished) {
          return;
        }
        ctx.done();
      });

      for (const [index, label] of STEPS.entries()) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'lantern-step';
        button.dataset.lanternStep = String(index);
        button.textContent = label;
        button.addEventListener('click', () => {
          if (finished) {
            return;
          }
          if (index === step) {
            step += 1;
            if (step === STEPS.length) {
              finished = true;
              ctx.vars.lanternLit = true;
              status.textContent = 'The wick catches. The lens fills with light.';
              done.hidden = false;
              done.focus();
            } else {
              status.textContent =
                step === 1
                  ? 'The reservoir is full. The wick is still cold.'
                  : 'The wick is trimmed. The match waits.';
            }
            return;
          }
          step = 0;
          status.textContent = 'The flame gutters and dies. Start again with the reservoir.';
        });
        controls.append(button);
      }

      controls.append(done);
      panel.append(title, status, controls);

      return {
        element: panel,
        destroy: () => panel.remove(),
      };
    },
  },
};
