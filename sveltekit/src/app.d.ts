// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}

	/** Injected by Vite define in vite.config.ts — mirrors RITUAL_SCHEMA_VERSION from src/constants/core.js */
	const RITUAL_SCHEMA_VERSION: number;
}

export {};
