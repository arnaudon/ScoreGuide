<script lang="ts">
	/** A one-series line over days, with a crosshair and the hovered value. */
	import * as m from '#lib/paraglide/messages.js';

	interface Props {
		title: string;
		points: { day: string; value: number }[];
		formatDay: (day: string) => string;
	}

	let { title, points, formatDay }: Props = $props();

	const W = 600;
	const H = 150;
	const PAD = { top: 10, right: 8, bottom: 22, left: 32 };
	const plotW = W - PAD.left - PAD.right;
	const plotH = H - PAD.top - PAD.bottom;

	/** A round top for the y axis: 1, 2, 5, 10, 20, 50… at least the largest value. */
	function niceMax(value: number): number {
		if (value <= 1) return 1;
		const step = 10 ** Math.floor(Math.log10(value));
		return ([1, 2, 5, 10].find((f) => f * step >= value) ?? 10) * step;
	}

	let top = $derived(niceMax(Math.max(0, ...points.map((p) => p.value))));
	let x = $derived((i: number) =>
		points.length > 1 ? PAD.left + (i / (points.length - 1)) * plotW : PAD.left + plotW / 2
	);
	let y = $derived((v: number) => PAD.top + plotH - (v / top) * plotH);
	let path = $derived(
		points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('')
	);
	let ticks = $derived([0, top / 2, top].filter((t) => Number.isInteger(t)));

	let hover: number | null = $state(null);
	let svg: SVGSVGElement | undefined = $state();

	function onMove(event: PointerEvent) {
		if (!svg || !points.length) return;
		const box = svg.getBoundingClientRect();
		const px = ((event.clientX - box.left) / box.width) * W;
		const i = Math.round(((px - PAD.left) / plotW) * (points.length - 1));
		hover = Math.min(points.length - 1, Math.max(0, i));
	}

	let shown = $derived(points[hover ?? points.length - 1]);
</script>

<figure class="min-w-0">
	<figcaption class="mb-1 flex items-baseline justify-between gap-2 text-sm">
		<span class="font-medium">{title}</span>
		{#if shown}
			<span class="text-muted-foreground tabular-nums" aria-live="polite">
				{m.chart_point({ day: formatDay(shown.day), value: shown.value })}
			</span>
		{/if}
	</figcaption>
	<svg
		bind:this={svg}
		viewBox="0 0 {W} {H}"
		class="h-auto w-full touch-none select-none"
		role="img"
		aria-label={title}
		onpointermove={onMove}
		onpointerleave={() => (hover = null)}
	>
		{#each ticks as t (t)}
			<line
				x1={PAD.left}
				x2={W - PAD.right}
				y1={y(t)}
				y2={y(t)}
				class="stroke-border"
				stroke-width="1"
			/>
			<text
				x={PAD.left - 6}
				y={y(t)}
				text-anchor="end"
				dominant-baseline="middle"
				class="fill-muted-foreground text-[11px] tabular-nums"
			>
				{t}
			</text>
		{/each}
		{#if points.length}
			<text x={PAD.left} y={H - 4} class="fill-muted-foreground text-[11px]">
				{formatDay(points[0].day)}
			</text>
			<text x={W - PAD.right} y={H - 4} text-anchor="end" class="fill-muted-foreground text-[11px]">
				{formatDay(points[points.length - 1].day)}
			</text>
			<path
				d={path}
				fill="none"
				class="stroke-primary"
				stroke-width="2"
				stroke-linejoin="round"
				stroke-linecap="round"
			/>
			{#if hover !== null}
				<line
					x1={x(hover)}
					x2={x(hover)}
					y1={PAD.top}
					y2={PAD.top + plotH}
					class="stroke-muted-foreground"
					stroke-width="1"
					stroke-dasharray="3 3"
				/>
			{/if}
			{#if shown}
				{@const i = hover ?? points.length - 1}
				<circle
					cx={x(i)}
					cy={y(shown.value)}
					r="4"
					class="fill-primary stroke-card"
					stroke-width="2"
				/>
			{/if}
		{/if}
	</svg>
</figure>
