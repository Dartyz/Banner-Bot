import { readFile, writeFile } from "node:fs/promises";

const ROBLOX_API_KEY = process.env.ROBLOX_API_KEY;
const DISCORD_WEBHOOK = process.env.DISCORD_WEBHOOK;
const UNIVERSE_ID = process.env.UNIVERSE_ID;
const FORCE_POST = process.env.FORCE_POST === "true";

const ROLE_ID = "1476436770726875157";
const DATASTORE = "BannerSystemDataV2";
const ENTRY = "CurrentBanner";
const STATE_FILE = "state.json";
const CHARACTERS_FILE = new URL("./characters.json", import.meta.url);

const MYTHICAL_RATE = "0.9%";
const LEGENDARY_RATE = "4%";
const MYTHICAL_COLOR = 0xff3b4e;
const LEGENDARY_COLORS = [0xffa629, 0xb45cff];

function fail(message) {
	console.error(`::error::${message}`);
	process.exit(1);
}

function skip(message) {
	console.log(`::warning::${message}`);
	process.exit(0);
}

async function readJson(path, fallback) {
	try {
		return JSON.parse(await readFile(path, "utf8"));
	} catch {
		return fallback;
	}
}

async function fetchBanner() {
	const url = `https://apis.roblox.com/cloud/v2/universes/${UNIVERSE_ID}/data-stores/${DATASTORE}/entries/${ENTRY}`;
	let response;
	try {
		response = await fetch(url, { headers: { "x-api-key": ROBLOX_API_KEY } });
	} catch (err) {
		skip(`Falha de rede ao consultar o Roblox: ${err.message}`);
	}
	if (response.status === 401 || response.status === 403) {
		fail(`Roblox recusou a chave (${response.status}). Confira ROBLOX_API_KEY, as permissões e o jogo escolhido na chave.`);
	}
	if (response.status === 404) {
		fail("Banner não encontrado no DataStore. Publique o script do jogo e rode !clearbanner uma vez.");
	}
	if (!response.ok) {
		skip(`Roblox respondeu ${response.status}`);
	}
	const data = await response.json();
	const banner = data.value;
	if (!banner || typeof banner.Mythical !== "string" || !Array.isArray(banner.Legendary)) {
		fail("O banner salvo no DataStore está em formato inesperado.");
	}
	return banner;
}

function describe(rarityLine, entry) {
	const lines = [rarityLine];
	if (entry.quote) lines.push(`*${entry.quote}*`);
	const extras = [];
	if (entry.info) extras.push(`[Info](${entry.info})`);
	if (extras.length) lines.push(extras.join(" · "));
	return lines.join("\n\n");
}

function buildPayload(banner, characters) {
	const entryOf = (name) => characters[name] ?? { name };
	const resetAt = banner.HourIdentifier * 3600;
	const resetLine = resetAt > Date.now() / 1000 ? ` Resets <t:${resetAt}:R>.` : "";

	const mythical = entryOf(banner.Mythical);
	const embeds = [
		{
			color: MYTHICAL_COLOR,
			title: `⭐ ${mythical.name}`,
			description: describe(`**Mythical** [${MYTHICAL_RATE}] · **[Featured]**`, mythical),
		},
		...banner.Legendary.slice(0, 2).map((key, index) => {
			const legendary = entryOf(key);
			return {
				color: LEGENDARY_COLORS[index],
				title: legendary.name,
				description: describe(`**Legendary** [${LEGENDARY_RATE}]`, legendary),
			};
		}),
	];
	embeds[embeds.length - 1].footer = { text: "Anime Strike" };
	embeds[embeds.length - 1].timestamp = new Date().toISOString();

	return {
		content: `<@&${ROLE_ID}> 🔔 **NEW BANNER!**${resetLine}`,
		allowed_mentions: { roles: [ROLE_ID] },
		embeds,
	};
}

async function postToDiscord(payload) {
	let response;
	try {
		response = await fetch(DISCORD_WEBHOOK, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(payload),
		});
	} catch (err) {
		skip(`Falha de rede ao postar no Discord: ${err.message}`);
	}
	if (response.status === 429) skip("Discord limitou os envios, tentando de novo na próxima execução.");
	if (!response.ok) fail(`Discord respondeu ${response.status}. Confira o secret DISCORD_WEBHOOK.`);
}

if (!ROBLOX_API_KEY || !DISCORD_WEBHOOK || !UNIVERSE_ID) {
	fail("Faltam ROBLOX_API_KEY, DISCORD_WEBHOOK (secrets) ou UNIVERSE_ID (variable).");
}

const banner = await fetchBanner();
const signature = `${banner.HourIdentifier}|${banner.Mythical}|${banner.Legendary.join(",")}`;
const state = await readJson(STATE_FILE, {});

if (!FORCE_POST && state.signature === signature) {
	console.log("Banner sem mudança.");
	process.exit(0);
}

const characters = await readJson(CHARACTERS_FILE, {});
await postToDiscord(buildPayload(banner, characters));

await writeFile(
	STATE_FILE,
	JSON.stringify({ signature, hour: banner.HourIdentifier, postedAt: new Date().toISOString() }, null, 2) + "\n",
);
console.log(`Banner postado: ${signature}`);
