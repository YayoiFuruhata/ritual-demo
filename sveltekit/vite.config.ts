import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
	plugins: [sveltekit()],
	define: {
		// Mirrors RITUAL_SCHEMA_VERSION global used in vanilla JS persistence layer
		RITUAL_SCHEMA_VERSION: 4
	},
	server: {
		// Proxy API calls to Express news-server in dev mode
		proxy: {
			'/jobs': 'http://localhost:4000',
			'/news': 'http://localhost:4000',
			'/groq': 'http://localhost:4000',
			'/claude': 'http://localhost:4000',
			'/gmail': 'http://localhost:4000',
			'/calendar': 'http://localhost:4000',
			'/shortlist': 'http://localhost:4000',
			'/jd': 'http://localhost:4000',
			'/jd-cache': 'http://localhost:4000',
			'/interview-prep': 'http://localhost:4000',
			'/parse-job-url': 'http://localhost:4000',
			'/parse-job-text': 'http://localhost:4000',
			'/api': 'http://localhost:4000'
		}
	},
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{ browser: 'chromium', headless: true }]
					},
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**']
				}
			},

			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
