import { Component, type ComponentType } from 'preact';

/** Skips redrawing while all props stay the same. Meant for rows of long tables. */
export function memo<P extends object>(Inner: ComponentType<P>): ComponentType<P> {
  return class Memo extends Component<P> {
    override shouldComponentUpdate(next: P) {
      const current: P = this.props;
      const keys = [...Object.keys(next), ...Object.keys(current)] as (keyof P)[];
      return keys.some((key) => next[key] !== current[key]);
    }

    override render() {
      return <Inner {...(this.props as P)} />;
    }
  };
}
