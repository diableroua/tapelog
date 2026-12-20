import type { ComponentChildren, HTMLAttributes, Ref } from 'preact';
import styles from './Panel.module.css';

type Props = {
	title: ComponentChildren;
	children: ComponentChildren;
	/** Shown under the content when there is nothing to show in it. */
	empty?: string | false | undefined;
	error?: string | undefined;
	scrollRef?: Ref<HTMLDivElement>;
	/** Attributes of the scrolling area. */
	scrollProps?: HTMLAttributes<HTMLDivElement>;
};

/** A titled block whose content scrolls on its own. */
export function Panel({ title, children, empty, error, scrollRef, scrollProps }: Props) {
	return (
		<section class={styles.panel}>
			<h2 class={styles.title}>{title}</h2>
			<div class={styles.scroll} {...scrollProps} ref={scrollRef}>
				{children}
				{empty && <p class={`${styles.note} dim`}>{empty}</p>}
			</div>
			{error && <p class={`${styles.note} error`}>{error}</p>}
		</section>
	);
}
