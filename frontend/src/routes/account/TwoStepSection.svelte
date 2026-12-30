<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as m from '#lib/paraglide/messages.js';

	type Result = {
		form?: string;
		error?: string;
		setup?: { secret: string; uri: string };
	} | null;

	let { enabled, form }: { enabled: boolean; form: Result } = $props();

	const result = $derived(form?.form === 'totp' ? form : null);
	const setup = $derived(enabled ? undefined : result?.setup);
</script>

<section class="bg-card text-card-foreground shadow-card rounded-md border p-4 sm:p-5">
	<h2 class="text-fancy-title mb-1 text-xl font-semibold">{m.two_step_title()}</h2>
	<p class="text-muted-foreground mb-4 text-sm">
		{enabled ? m.two_step_on() : m.two_step_off()}
	</p>

	{#if !enabled && !setup}
		<form method="POST" action="?/totp_setup" class="space-y-3" use:enhance>
			<label for="totp_password" class="text-sm font-medium">{m.current_password()}</label>
			<Input
				id="totp_password"
				name="current_password"
				type="password"
				autocomplete="current-password"
				required
			/>
			<Button type="submit">{m.two_step_start()}</Button>
		</form>
	{:else}
		<form method="POST" action="?/totp_toggle" class="space-y-3" use:enhance>
			{#if setup}
				<p class="text-sm">{m.two_step_secret()}</p>
				<code class="bg-muted block rounded-md px-3 py-2 text-sm break-all">{setup.secret}</code>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an app link, not a route -->
				<a href={setup.uri} class="text-primary text-sm hover:underline">{m.two_step_open()}</a>
				<input type="hidden" name="secret" value={setup.secret} />
				<input type="hidden" name="uri" value={setup.uri} />
			{/if}
			<input type="hidden" name="enable" value={String(!enabled)} />
			<label for="totp_code" class="block text-sm font-medium">{m.otp_code()}</label>
			<Input
				id="totp_code"
				name="code"
				inputmode="numeric"
				autocomplete="one-time-code"
				maxlength={16}
				required
			/>
			<Button type="submit">{enabled ? m.two_step_turn_off() : m.two_step_turn_on()}</Button>
		</form>
	{/if}

	{#if result?.error}
		<p role="alert" class="text-destructive mt-3 text-sm font-medium">{result.error}</p>
	{/if}
</section>
