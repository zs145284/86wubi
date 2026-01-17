function WubiInput() {
	const whitespaceCharacters = [' ', ' ',
		'\b', '\t', '\n', '\v', '\f', '\r', `\"`, `\'`, `\\`,
		'\u0008', '\u0009', '\u000A', '\u000B', '\u000C',
		'\u000D', '\u0020', '\u0022', '\u0027', '\u005C',
		'\u00A0', '\u2028', '\u2029', '\uFEFF'];

	const stopWords = '\'"()[]{}<>.,:;!?*&^%$#@~`-_=+/\\|' +
		'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ' +
		'0123456789' +
		'，。“”《》——！？：、‘’';

	const modeStorageKey = 'mode';
	const defaultTimeoutMs = 5000;
	const prefixOkLenThreshold = 2;
	const staticCachePrefix = '86wubi-static-';
	const gifCachePrefix = '86wubi-gif-';
	const charTextId = 'text_char_current';
	const charProgressKey = 'char_progress';
	const s04MigrationKey = 'migration_s04_v1_done';
	const timeoutDefaultMsKey = 'timeout_default_ms';
	const timeoutPersonalizedEnabledKey = 'timeout_personalized_enabled';
	const timeoutMinMsKey = 'timeout_min_ms';
	const timeoutFactorKey = 'timeout_factor';
	const s09MasteryRulesKey = 's09_mastery_rules_v1';
	const s09AchievementsKey = 's09_achievements_v1';

	function isSpace(str) {
		for (const space of whitespaceCharacters) {
			if (str.indexOf(space) > -1) {
				return true;
			}
		}
		return false;
	}

	function isStopWord(str) {
		return !str || stopWords.indexOf(str) > -1;
	}

	function moveInputBox() {
		const cursor = document.getElementById('cursor');
		cursor.getBoundingClientRect();
		const {offsetLeft, offsetTop, offsetHeight} = cursor;
		const inputbox = document.getElementById('inputbox');
		const styleTop = offsetTop + offsetHeight;
		const styleLeft = offsetLeft;
		const styleHash = styleLeft * 10007 + styleTop;
		inputbox.style.top = styleTop;
		inputbox.style.left = styleLeft;
		const inputtext = document.getElementById('inputtext');
		inputtext.focus();
		return styleHash;
	}

	const waitRenderingResultMs = 50;
	const cancelWaitAfterSameRenderingResult = 10;

	const triggerMoveInputBox = (() => {
		let intervalId = undefined;
		return () => {
			if (intervalId) {
				return;
			}
			let lastStyleHash = moveInputBox();
			let sameCount = 0;
			intervalId = setInterval(
				() => {
					currentStyleHash = moveInputBox();
					if (lastStyleHash === currentStyleHash) {
						sameCount += 1;
					} else {
						sameCount = 0;
					}
					lastStyleHash = currentStyleHash;
					if (sameCount > cancelWaitAfterSameRenderingResult) {
						clearInterval(intervalId);
						intervalId = undefined;
					}
				},
				waitRenderingResultMs
			);
		}
	})();

	function normalizeMode(mode) {
		if (mode === 'code' || mode === 'char') {
			return mode;
		}
		return 'char';
	}

	function makeId(prefix) {
		return prefix + '_' + Date.now() + '_' + Math.random().toString(16).slice(2);
	}

	function computeSrsQuality({result, rtMs, unitTimeoutMs}) {
		if (result === 'wrong') return 2;
		if (result === 'timeout') return 1;
		if (result === 'skip') return 0;
		if (result !== 'correct') return 0;
		const timeout = typeof unitTimeoutMs === 'number' && Number.isFinite(unitTimeoutMs) ? unitTimeoutMs : null;
		const rt = typeof rtMs === 'number' && Number.isFinite(rtMs) ? rtMs : null;
		if (!timeout || timeout <= 0 || !rt || rt < 0) {
			return 4;
		}
		if (rt <= timeout * 0.5) return 5;
		if (rt <= timeout) return 4;
		return 3;
	}

	function updateSrsFields({repetitions, intervalDays, ef, quality}) {
		const q = typeof quality === 'number' && Number.isFinite(quality) ? quality : 0;
		let rep = typeof repetitions === 'number' && Number.isFinite(repetitions) ? repetitions : 0;
		let interval = typeof intervalDays === 'number' && Number.isFinite(intervalDays) ? intervalDays : 0;
		let ease = typeof ef === 'number' && Number.isFinite(ef) ? ef : 2.5;
		if (q < 3) {
			rep = 0;
			interval = 1;
			return {repetitions: rep, intervalDays: interval, ef: ease};
		}
		rep += 1;
		if (rep === 1) {
			interval = 1;
		} else if (rep === 2) {
			interval = 6;
		} else {
			const prev = interval > 0 ? interval : 1;
			interval = Math.max(1, Math.round(prev * ease));
		}
		const dq = 5 - q;
		ease = Math.max(1.3, ease + (0.1 - dq * (0.08 + dq * 0.02)));
		return {repetitions: rep, intervalDays: interval, ef: ease};
	}

	function createBatchWriter({flushFn, flushMs = 200, maxBatch = 20}) {
		let queue = [];
		let timer = null;
		let flushing = null;

		async function flush() {
			if (flushing) {
				return flushing;
			}
			if (timer) {
				clearTimeout(timer);
				timer = null;
			}
			const batch = queue;
			queue = [];
			if (batch.length === 0) {
				return;
			}
			flushing = (async () => {
				try {
					await flushFn(batch);
				} finally {
					flushing = null;
				}
			})();
			return flushing;
		}

		return {
			push(item) {
				queue.push(item);
				if (queue.length >= maxBatch) {
					return flush();
				}
				if (!timer) {
					timer = setTimeout(flush, flushMs);
				}
				return null;
			},
			flushNow: flush
		};
	}

	function idbRequest(req) {
		return new Promise((resolve, reject) => {
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => reject(req.error || new Error('IDB request failed'));
		});
	}

	function idbTxnDone(tx) {
		return new Promise((resolve, reject) => {
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error || new Error('IDB transaction failed'));
			tx.onabort = () => reject(tx.error || new Error('IDB transaction aborted'));
		});
	}

	function createStorage(opts) {
		const DB_NAME = opts?.dbName || '86wubi';
		const DB_VERSION = 3;
		let db = null;

		function toIdbCloneable(value, seen) {
			if (value === null) {
				return null;
			}
			const t = typeof value;
			if (t === 'string' || t === 'number' || t === 'boolean' || t === 'bigint') {
				return value;
			}
			if (t === 'undefined' || t === 'function' || t === 'symbol') {
				return null;
			}
			if (value instanceof Date) {
				return new Date(value.getTime());
			}
			if (value instanceof RegExp) {
				return new RegExp(value.source, value.flags);
			}
			if (value instanceof ArrayBuffer) {
				return value.slice(0);
			}
			if (ArrayBuffer.isView(value)) {
				if (value instanceof DataView) {
					return new DataView(value.buffer.slice(0), value.byteOffset, value.byteLength);
				}
				if (typeof value.slice === 'function') {
					return value.slice();
				}
				try {
					return new value.constructor(value);
				} catch (e) {
					return null;
				}
			}
			if (!seen) {
				seen = new WeakMap();
			}
			if (seen.has(value)) {
				return seen.get(value);
			}
			if (Array.isArray(value)) {
				const out = new Array(value.length);
				seen.set(value, out);
				for (let i = 0; i < value.length; i++) {
					out[i] = toIdbCloneable(value[i], seen);
				}
				return out;
			}
			if (value instanceof Map) {
				const out = [];
				seen.set(value, out);
				for (const [k, v] of value.entries()) {
					out.push([toIdbCloneable(k, seen), toIdbCloneable(v, seen)]);
				}
				return out;
			}
			if (value instanceof Set) {
				const out = [];
				seen.set(value, out);
				for (const v of value.values()) {
					out.push(toIdbCloneable(v, seen));
				}
				return out;
			}
			const out = {};
			seen.set(value, out);
			for (const k of Object.keys(value)) {
				const v = value[k];
				const vt = typeof v;
				if (vt === 'undefined' || vt === 'function' || vt === 'symbol') {
					continue;
				}
				out[k] = toIdbCloneable(v, seen);
			}
			return out;
		}

		async function open() {
			if (db) {
				return db;
			}
			db = await new Promise((resolve, reject) => {
				const req = indexedDB.open(DB_NAME, DB_VERSION);
				req.onupgradeneeded = () => {
					const d = req.result;
					if (!d.objectStoreNames.contains('settings')) {
						d.createObjectStore('settings', {keyPath: 'key'});
					}
					if (!d.objectStoreNames.contains('texts')) {
						d.createObjectStore('texts', {keyPath: 'id'});
					}
					if (!d.objectStoreNames.contains('sessions')) {
						const s = d.createObjectStore('sessions', {keyPath: 'id'});
						s.createIndex('startedAt', 'startedAt', {unique: false});
						s.createIndex('mode', 'mode', {unique: false});
					}
					if (!d.objectStoreNames.contains('items')) {
						const it = d.createObjectStore('items', {keyPath: 'id'});
						it.createIndex('sessionId', 'sessionId', {unique: false});
						it.createIndex('startedAt', 'startedAt', {unique: false});
					}
					if (!d.objectStoreNames.contains('characters')) {
						const c = d.createObjectStore('characters', {keyPath: 'char'});
						c.createIndex('freqRank', 'freqRank', {unique: false});
					}
					if (!d.objectStoreNames.contains('mappings')) {
						const m = d.createObjectStore('mappings', {keyPath: 'id'});
						m.createIndex('type', 'type', {unique: false});
					}
					if (!d.objectStoreNames.contains('words')) {
						const w = d.createObjectStore('words', {keyPath: 'word'});
						w.createIndex('freqRank', 'freqRank', {unique: false});
					}
					if (!d.objectStoreNames.contains('unitStats')) {
						const us = d.createObjectStore('unitStats', {keyPath: 'id'});
						us.createIndex('dueAt', 'dueAt', {unique: false});
						us.createIndex('updatedAt', 'updatedAt', {unique: false});
					}
				};
				req.onsuccess = () => resolve(req.result);
				req.onerror = () => reject(req.error || new Error('IDB open failed'));
			});
			return db;
		}

		function close() {
			if (db) {
				try {
					db.close();
				} catch (e) {
				}
			}
			db = null;
		}

		function ensureOpen() {
			if (!db) {
				throw new Error('DB not open');
			}
		}

		async function getSetting(key) {
			ensureOpen();
			const tx = db.transaction(['settings'], 'readonly');
			const store = tx.objectStore('settings');
			const row = await idbRequest(store.get(key));
			await idbTxnDone(tx);
			return row ? row.value : null;
		}

		async function batchPutSettings(entries) {
			ensureOpen();
			const tx = db.transaction(['settings'], 'readwrite');
			const store = tx.objectStore('settings');
			const now = Date.now();
			for (const e of entries) {
				store.put({key: e.key, value: toIdbCloneable(e.value), updatedAt: now});
			}
			await idbTxnDone(tx);
		}

		async function getText(id) {
			ensureOpen();
			const tx = db.transaction(['texts'], 'readonly');
			const store = tx.objectStore('texts');
			const row = await idbRequest(store.get(id));
			await idbTxnDone(tx);
			return row ? row.content : null;
		}

		async function putText({id, title, content, source, constraints}) {
			ensureOpen();
			const tx = db.transaction(['texts'], 'readwrite');
			const store = tx.objectStore('texts');
			store.put({id, title: title ?? null, content, source: source ?? 'builtin', constraints: constraints ? toIdbCloneable(constraints) : null, updatedAt: Date.now()});
			await idbTxnDone(tx);
		}

		async function putSession(session) {
			ensureOpen();
			const tx = db.transaction(['sessions'], 'readwrite');
			const store = tx.objectStore('sessions');
			store.put(toIdbCloneable(session));
			await idbTxnDone(tx);
		}

		async function deleteSession(id) {
			ensureOpen();
			const tx = db.transaction(['sessions'], 'readwrite');
			tx.objectStore('sessions').delete(id);
			await idbTxnDone(tx);
		}

		async function listSessions(limit = 20) {
			ensureOpen();
			const tx = db.transaction(['sessions'], 'readonly');
			const store = tx.objectStore('sessions');
			const index = store.index('startedAt');
			const out = [];
			let cursor = await idbRequest(index.openCursor(null, 'prev'));
			while (cursor && out.length < limit) {
				out.push(cursor.value);
				cursor = await idbRequest(cursor.continue());
			}
			await idbTxnDone(tx);
			return out;
		}

		async function batchPutItems(items) {
			ensureOpen();
			const tx = db.transaction(['items'], 'readwrite');
			const store = tx.objectStore('items');
			for (const item of items) {
				store.put(toIdbCloneable(item));
			}
			await idbTxnDone(tx);
		}

		async function listItemsBySessionId(sessionId) {
			ensureOpen();
			const tx = db.transaction(['items'], 'readonly');
			const store = tx.objectStore('items');
			const index = store.index('sessionId');
			const out = [];
			let cursor = await idbRequest(index.openCursor(IDBKeyRange.only(sessionId), 'next'));
			while (cursor) {
				out.push(cursor.value);
				cursor = await idbRequest(cursor.continue());
			}
			await idbTxnDone(tx);
			out.sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
			return out;
		}

		async function deleteItemsBySessionId(sessionId) {
			ensureOpen();
			const tx = db.transaction(['items'], 'readwrite');
			const store = tx.objectStore('items');
			const index = store.index('sessionId');
			let cursor = await idbRequest(index.openCursor(IDBKeyRange.only(sessionId), 'next'));
			while (cursor) {
				cursor.delete();
				cursor = await idbRequest(cursor.continue());
			}
			await idbTxnDone(tx);
		}

		async function batchPutCharacters(rows) {
			ensureOpen();
			const tx = db.transaction(['characters'], 'readwrite');
			const store = tx.objectStore('characters');
			const now = Date.now();
			for (const r of rows || []) {
				store.put({char: r.char, freqRank: r.freqRank ?? null, tags: r.tags ?? [], updatedAt: now});
			}
			await idbTxnDone(tx);
		}

		async function deleteCharacters(chars) {
			ensureOpen();
			const tx = db.transaction(['characters'], 'readwrite');
			const store = tx.objectStore('characters');
			for (const ch of chars || []) {
				store.delete(ch);
			}
			await idbTxnDone(tx);
		}

		async function listAllCharacters() {
			ensureOpen();
			const tx = db.transaction(['characters'], 'readonly');
			const store = tx.objectStore('characters');
			const all = await idbRequest(store.getAll());
			await idbTxnDone(tx);
			return all;
		}

		async function batchPutMappings(rows) {
			ensureOpen();
			const tx = db.transaction(['mappings'], 'readwrite');
			const store = tx.objectStore('mappings');
			const now = Date.now();
			for (const r of rows || []) {
				store.put({id: r.id, type: r.type, value: r.value, code: r.code, updatedAt: now});
			}
			await idbTxnDone(tx);
		}

		async function deleteMappings(ids) {
			ensureOpen();
			const tx = db.transaction(['mappings'], 'readwrite');
			const store = tx.objectStore('mappings');
			for (const id of ids || []) {
				store.delete(id);
			}
			await idbTxnDone(tx);
		}

		async function listMappingsByType(type) {
			ensureOpen();
			const tx = db.transaction(['mappings'], 'readonly');
			const store = tx.objectStore('mappings');
			const index = store.index('type');
			const out = [];
			let cursor = await idbRequest(index.openCursor(IDBKeyRange.only(type), 'next'));
			while (cursor) {
				out.push(cursor.value);
				cursor = await idbRequest(cursor.continue());
			}
			await idbTxnDone(tx);
			return out;
		}

		async function batchPutWords(rows) {
			ensureOpen();
			const tx = db.transaction(['words'], 'readwrite');
			const store = tx.objectStore('words');
			const now = Date.now();
			for (const r of rows || []) {
				store.put({word: r.word, freqRank: r.freqRank ?? null, tags: r.tags ?? [], updatedAt: now});
			}
			await idbTxnDone(tx);
		}

		async function listAllWords() {
			ensureOpen();
			const tx = db.transaction(['words'], 'readonly');
			const store = tx.objectStore('words');
			const all = await idbRequest(store.getAll());
			await idbTxnDone(tx);
			return all;
		}

		async function batchPutUnitStats(rows) {
			ensureOpen();
			const tx = db.transaction(['unitStats'], 'readwrite');
			const store = tx.objectStore('unitStats');
			for (const r of rows || []) {
				store.put(toIdbCloneable(r));
			}
			await idbTxnDone(tx);
		}

		async function listAllUnitStats() {
			ensureOpen();
			const tx = db.transaction(['unitStats'], 'readonly');
			const store = tx.objectStore('unitStats');
			const all = await idbRequest(store.getAll());
			await idbTxnDone(tx);
			return all;
		}

		async function deleteUnitStats(ids) {
			ensureOpen();
			const tx = db.transaction(['unitStats'], 'readwrite');
			const store = tx.objectStore('unitStats');
			for (const id of ids || []) {
				store.delete(id);
			}
			await idbTxnDone(tx);
		}

		async function exportAll() {
			ensureOpen();
			const readAll = async (storeName) => {
				const tx = db.transaction([storeName], 'readonly');
				const store = tx.objectStore(storeName);
				const all = await idbRequest(store.getAll());
				await idbTxnDone(tx);
				return all;
			};
			const [settings, texts, sessions, items, characters, mappings, words, unitStats] = await Promise.all([
				readAll('settings'),
				readAll('texts'),
				readAll('sessions'),
				readAll('items'),
				readAll('characters'),
				readAll('mappings'),
				readAll('words'),
				readAll('unitStats')
			]);
			return {settings, texts, sessions, items, characters, mappings, words, unitStats};
		}

		async function clearAll() {
			ensureOpen();
			const tx = db.transaction(['settings', 'texts', 'sessions', 'items', 'characters', 'mappings', 'words', 'unitStats'], 'readwrite');
			tx.objectStore('settings').clear();
			tx.objectStore('texts').clear();
			tx.objectStore('sessions').clear();
			tx.objectStore('items').clear();
			tx.objectStore('characters').clear();
			tx.objectStore('mappings').clear();
			tx.objectStore('words').clear();
			tx.objectStore('unitStats').clear();
			await idbTxnDone(tx);
		}

		async function importAll({settings, texts, sessions, items, characters, mappings, words, unitStats}) {
			ensureOpen();
			const tx = db.transaction(['settings', 'texts', 'sessions', 'items', 'characters', 'mappings', 'words', 'unitStats'], 'readwrite');
			const sStore = tx.objectStore('settings');
			const tStore = tx.objectStore('texts');
			const seStore = tx.objectStore('sessions');
			const iStore = tx.objectStore('items');
			const cStore = tx.objectStore('characters');
			const mStore = tx.objectStore('mappings');
			const wStore = tx.objectStore('words');
			const usStore = tx.objectStore('unitStats');
			for (const row of settings || []) {
				sStore.put(toIdbCloneable(row));
			}
			for (const row of texts || []) {
				tStore.put(toIdbCloneable(row));
			}
			for (const row of sessions || []) {
				seStore.put(toIdbCloneable(row));
			}
			for (const row of items || []) {
				iStore.put(toIdbCloneable(row));
			}
			for (const row of characters || []) {
				cStore.put(toIdbCloneable(row));
			}
			for (const row of mappings || []) {
				mStore.put(toIdbCloneable(row));
			}
			for (const row of words || []) {
				wStore.put(toIdbCloneable(row));
			}
			for (const row of unitStats || []) {
				usStore.put(toIdbCloneable(row));
			}
			await idbTxnDone(tx);
		}

		return {
			open,
			close,
			getSetting,
			batchPutSettings,
			getText,
			putText,
			putSession,
			deleteSession,
			listSessions,
			batchPutItems,
			listItemsBySessionId,
			deleteItemsBySessionId,
			batchPutCharacters,
			deleteCharacters,
			listAllCharacters,
			batchPutMappings,
			deleteMappings,
			listMappingsByType,
			batchPutWords,
			listAllWords,
			batchPutUnitStats,
			listAllUnitStats,
			deleteUnitStats,
			exportAll,
			clearAll,
			importAll
		};
	}

	function computeSessionMetrics({session, items}) {
		const endedAt = session.endedAt ?? Date.now();
		const attempted = items.filter(i => i.result !== 'skip');
		const correct = attempted.filter(i => i.result === 'correct');
		const wrong = attempted.filter(i => i.result === 'wrong');
		const timeout = attempted.filter(i => i.result === 'timeout');

		const durationMinutes = Math.max(0.001, (endedAt - session.startedAt) / 60000);
		const cpm = correct.length / durationMinutes;

		const kspc = correct.length === 0
			? 0
			: correct.reduce((s, i) => s + (i.keystrokeCount ?? 0), 0) / correct.length;

		const correctRt = correct.filter(i => typeof i.rtMs === 'number' && Number.isFinite(i.rtMs));
		const avgRtMs = correctRt.length === 0
			? 0
			: correctRt.reduce((s, i) => s + i.rtMs, 0) / correctRt.length;

		return {
			accuracy: attempted.length === 0 ? 0 : correct.length / attempted.length,
			cpm,
			kspc,
			avgRtMs,
			timeoutRate: attempted.length === 0 ? 0 : timeout.length / attempted.length,
			counts: {attempted: attempted.length, correct: correct.length, wrong: wrong.length, timeout: timeout.length}
		};
	}

	function computeWeakTopN(items, topN = 5) {
		const attempted = items.filter(i => i.result !== 'skip');
		const perUnit = {};
		for (const item of attempted) {
			const k = item.unitValue || '';
			if (!perUnit[k]) {
				perUnit[k] = {unitValue: k, wrong: 0, timeout: 0, rtSum: 0, rtCount: 0};
			}
			const u = perUnit[k];
			if (item.result === 'wrong') {
				u.wrong += 1;
			} else if (item.result === 'timeout') {
				u.timeout += 1;
			} else if (item.result === 'correct') {
				if (typeof item.rtMs === 'number' && Number.isFinite(item.rtMs)) {
					u.rtSum += item.rtMs;
					u.rtCount += 1;
				}
			}
		}
		const units = Object.values(perUnit);
		const topErrors = units
			.map(u => ({unitValue: u.unitValue, errorCount: u.wrong + u.timeout}))
			.filter(u => u.errorCount > 0)
			.sort((a, b) => b.errorCount - a.errorCount)
			.slice(0, topN);
		const topTimeout = units
			.map(u => ({unitValue: u.unitValue, timeoutCount: u.timeout}))
			.filter(u => u.timeoutCount > 0)
			.sort((a, b) => b.timeoutCount - a.timeoutCount)
			.slice(0, topN);
		const topRt = units
			.filter(u => u.rtCount > 0)
			.map(u => ({unitValue: u.unitValue, avgRtMs: u.rtSum / u.rtCount}))
			.sort((a, b) => b.avgRtMs - a.avgRtMs)
			.slice(0, topN);

		return {topErrors, topTimeout, topRt};
	}

	function commonPrefixLen(a, b) {
		const n = Math.min(a.length, b.length);
		let i = 0;
		for (; i < n; i++) {
			if (a[i] !== b[i]) {
				return i;
			}
		}
		return i;
	}

	function classifyCodeError({expected, inputNormalized}) {
		const e = expected || '';
		const i = inputNormalized || '';
		const cpl = commonPrefixLen(e, i);
		let firstDiffIndex = null;
		if (cpl < Math.min(e.length, i.length)) {
			firstDiffIndex = cpl;
		}
		let errorType = null;
		if (i.length < e.length && e.startsWith(i)) {
			errorType = 'missing_keystrokes';
		} else if (i.length > e.length && i.startsWith(e)) {
			errorType = 'extra_keystrokes';
		} else if (cpl === 0) {
			errorType = 'totally_wrong';
		} else if (firstDiffIndex !== null && firstDiffIndex < prefixOkLenThreshold) {
			errorType = 'wrong_prefix';
		} else if (firstDiffIndex !== null) {
			errorType = 'wrong_suffix';
		} else {
			errorType = 'totally_wrong';
		}
		return {errorType, commonPrefixLen: cpl, firstDiffIndex};
	}

	const codeDemoPairs = [
		['我', 'trnt'],
		['你', 'wqiy'],
		['他', 'wbh'],
		['们', 'wuu'],
		['是', 'jgh'],
		['的', 'rqyy'],
		['一', 'ggll'],
		['不', 'gii'],
		['了', 'bn'],
		['在', 'dhfd'],
		['人', 'wwww'],
		['有', 'def'],
		['中', 'khk'],
		['国', 'lgyi'],
		['大', 'dddd'],
		['小', 'iiii'],
		['上', 'hhgg'],
		['下', 'ghii'],
		['天', 'gdi'],
		['地', 'fbg'],
		['学', 'ipbf'],
		['习', 'nnyg'],
		['打', 'rsh'],
		['字', 'pbf'],
		['练', 'xanw'],
		['码', 'cg'],
		['快', 'nnhy'],
		['慢', 'nntj'],
		['新', 'usru'],
		['旧', 'hjgg']
	];

	const codeDemoMap = (() => {
		const m = {};
		for (const [ch, code] of codeDemoPairs) {
			m[ch] = code;
		}
		return m;
	})();

	function normalizeCodeInput(input) {
		if (!input) {
			return '';
		}
		return input.toLowerCase().replace(/[^a-z]/g, '');
	}

	function calcP90Ms(values) {
		const list = Array.isArray(values) ? values.filter(v => typeof v === 'number' && Number.isFinite(v)) : [];
		if (list.length === 0) {
			return null;
		}
		const sorted = list.slice().sort((a, b) => a - b);
		const idx = Math.max(0, Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.9)));
		return Math.round(sorted[idx]);
	}

	function unitStatId(unitType, unitValue) {
		return `${unitType}:${unitValue}`;
	}

	function computeCoverage({requiredUnits, content}) {
		const text = String(content || '');
		const required = Array.isArray(requiredUnits) ? requiredUnits.map(u => String(u || '')).filter(Boolean) : [];
		const uniq = [];
		const seen = new Set();
		for (const u of required) {
			if (!seen.has(u)) {
				seen.add(u);
				uniq.push(u);
			}
		}
		if (uniq.length === 0) {
			return {coverageRate: 1, missingUnits: []};
		}
		const missing = [];
		for (const u of uniq) {
			if (text.indexOf(u) < 0) {
				missing.push(u);
			}
		}
		return {coverageRate: (uniq.length - missing.length) / uniq.length, missingUnits: missing};
	}

	function generateDailyPlan({dueUnits, weakUnits, newUnits, size}) {
		const target = Math.max(1, Math.round(Number(size) || 0));
		const due = Array.isArray(dueUnits) ? dueUnits.map(u => String(u || '')).filter(Boolean) : [];
		const weak = Array.isArray(weakUnits) ? weakUnits.map(u => String(u || '')).filter(Boolean) : [];
		const fresh = Array.isArray(newUnits) ? newUnits.map(u => String(u || '')).filter(Boolean) : [];
		const aN = Math.max(0, Math.round(target * 0.7));
		const bN = Math.max(0, Math.round(target * 0.2));
		const a = due.slice(0, aN);
		const b = weak.slice(0, bN);
		const c = fresh.slice(0, Math.max(0, target - a.length - b.length));
		const unitList = [];
		const used = new Set();
		const counts = {due: 0, weak: 0, new: 0};
		function push(u, src) {
			if (!u || used.has(u)) return;
			used.add(u);
			unitList.push(u);
			counts[src] += 1;
		}
		for (const u of a) push(u, 'due');
		for (const u of b) push(u, 'weak');
		for (const u of c) push(u, 'new');
		const sources = [{src: 'due', list: due}, {src: 'weak', list: weak}, {src: 'new', list: fresh}];
		for (const {src, list} of sources) {
			if (unitList.length >= target) break;
			for (const u of list) {
				if (unitList.length >= target) break;
				push(u, src);
			}
		}
		return {
			id: makeId('p'),
			unitList,
			explainSummary: `到期 ${counts.due}，薄弱 ${counts.weak}，新字 ${counts.new}，总计 ${unitList.length}`,
			counts
		};
	}

	function dateKeyLocal(ts) {
		const d = new Date(ts);
		const y = d.getFullYear();
		const m = String(d.getMonth() + 1).padStart(2, '0');
		const day = String(d.getDate()).padStart(2, '0');
		return `${y}-${m}-${day}`;
	}

	function startOfLocalDayMs(ts) {
		const d = new Date(ts);
		d.setHours(0, 0, 0, 0);
		return d.getTime();
	}

	function readFileAsText(file) {
		if (!file) {
			return Promise.resolve('');
		}
		if (typeof file.text === 'function') {
			return file.text();
		}
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(String(reader.result || ''));
			reader.onerror = () => reject(reader.error || new Error('file read failed'));
			reader.readAsText(file);
		});
	}

	function parseSimpleCsv(text) {
		const lines = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter(l => l.trim());
		if (lines.length === 0) {
			return {headers: [], rows: []};
		}
		const splitLine = (line) => line.split(',').map(s => s.trim());
		const headers = splitLine(lines[0]);
		const rows = [];
		for (let i = 1; i < lines.length; i++) {
			const parts = splitLine(lines[i]);
			const row = {};
			for (let j = 0; j < headers.length; j++) {
				row[headers[j]] = parts[j] ?? '';
			}
			rows.push(row);
		}
		return {headers, rows};
	}

	function normalizeTags(raw) {
		if (!raw) {
			return [];
		}
		if (Array.isArray(raw)) {
			return raw.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim());
		}
		const s = String(raw);
		const parts = s.split(/[;|]/g).map(t => t.trim()).filter(Boolean);
		return parts.length ? parts : [s.trim()].filter(Boolean);
	}

	function parseCharactersDataset({text, filename}) {
		const s = String(text || '').trim();
		if (!s) {
			return {rows: [], error: '文件为空'};
		}
		const isJson = (filename || '').toLowerCase().endsWith('.json') || s.startsWith('{') || s.startsWith('[');
		if (isJson) {
			let payload = null;
			try {
				payload = JSON.parse(s);
			} catch (e) {
				return {rows: [], error: 'JSON 解析失败'};
			}
			const version = payload?.schemaVersion ?? payload?.meta?.schemaVersion ?? null;
			if (version !== 1) {
				return {rows: [], error: '版本不兼容'};
			}
			const chars = payload?.characters || [];
			if (!Array.isArray(chars)) {
				return {rows: [], error: 'characters 字段格式错误'};
			}
			const rows = [];
			for (const c of chars) {
				const ch = c?.char;
				if (typeof ch !== 'string' || !ch) {
					continue;
				}
				rows.push({char: ch, freqRank: Number.isFinite(Number(c?.freqRank)) ? Number(c.freqRank) : null, tags: normalizeTags(c?.tags)});
			}
			return {rows, error: null};
		}

		const {rows: csvRows} = parseSimpleCsv(s);
		const out = [];
		for (const r of csvRows) {
			const ch = r.char || r['字符'] || r['汉字'] || '';
			if (!ch) {
				continue;
			}
			const freqRaw = r.freqRank || r['freqRank'] || r['频率'] || r['排名'] || '';
			const freqRank = Number.isFinite(Number(freqRaw)) ? Number(freqRaw) : null;
			const tags = normalizeTags(r.tags || r['tags'] || r['领域'] || '');
			out.push({char: ch, freqRank, tags});
		}
		return {rows: out, error: null};
	}

	function parseMappingsDataset({text, filename}) {
		const s = String(text || '').trim();
		if (!s) {
			return {rows: [], error: '文件为空'};
		}
		const isJson = (filename || '').toLowerCase().endsWith('.json') || s.startsWith('{') || s.startsWith('[');
		if (isJson) {
			let payload = null;
			try {
				payload = JSON.parse(s);
			} catch (e) {
				return {rows: [], error: 'JSON 解析失败'};
			}
			const version = payload?.schemaVersion ?? payload?.meta?.schemaVersion ?? null;
			if (version !== 1) {
				return {rows: [], error: '版本不兼容'};
			}
			const maps = payload?.mappings || [];
			if (!Array.isArray(maps)) {
				return {rows: [], error: 'mappings 字段格式错误'};
			}
			const rows = [];
			for (const m of maps) {
				const type = m?.type;
				const value = m?.value;
				const code = typeof m?.code === 'string' ? normalizeCodeInput(m.code) : '';
				if ((type !== 'char' && type !== 'word') || typeof value !== 'string' || !value || !code) {
					continue;
				}
				rows.push({id: `${type}:${value}`, type, value, code});
			}
			return {rows, error: null};
		}

		const {rows: csvRows} = parseSimpleCsv(s);
		const out = [];
		for (const r of csvRows) {
			const type = (r.type || r['类型'] || '').trim();
			const value = (r.value || r['value'] || r['字词'] || '').trim();
			const code = normalizeCodeInput(r.code || r['code'] || r['编码'] || '');
			if ((type !== 'char' && type !== 'word') || !value || !code) {
				continue;
			}
			out.push({id: `${type}:${value}`, type, value, code});
		}
		return {rows: out, error: null};
	}


	addEventListener("resize", () => {
		triggerMoveInputBox()
	});

	return {
		target: "Loading...",
		progress: Number(localStorage.getItem("progress")) || 0,
		inputtext: '',

		mode: normalizeMode(localStorage.getItem(modeStorageKey)),

		storage: null,
		idbReady: false,
		idbErrorText: '',
		useLegacyLocalStorage: false,
		persistStatusText: '',
		exportStatusText: '',
		selfTestStatusText: '',
		datasetStatusText: '',
		datasetSelfTestStatusText: '',
		timeoutSelfTestStatusText: '',
		s07SelfTestStatusText: '',
		s10SelfTestStatusText: '',
		aiHealthStatusText: '',
		aiDeepseekProxyAvailable: false,
		aiEntryVisible: false,
		aiGenerateStatusText: '',
		aiGeneratedPreviewText: '',
		s09ProgressStatusText: '',
		s09ProgressPreviewText: '',
		s09PrescriptionText: '',
		s09AchievementsPreviewText: '',
		s09MasteryRules: null,
		s09Achievements: null,
		charactersCount: 0,
		mappingsCharCount: 0,
		mappingsWordCount: 0,
		availableTags: [],
		selectedTags: [],
		newUnitsPerDay: 20,
		dailyPlanSize: 60,
		generatedUnitList: [],
		generatedUnitPreviewText: '',
		weakUnitsRecentN: 200,
		weakUnitsPreviewText: '',
		todayPlanByMode: {char: null, code: null},
		todayPlanPreviewByMode: {char: '', code: ''},
		todayPlanStatusText: '',
		pendingPlanIdByMode: {char: null, code: null},
		codeUnitList: [],
		mappingCacheByChar: {},
		mappingCacheReady: false,
		unitStatsById: {},
		unitStatsWriter: null,
		timeoutDefaultMs: defaultTimeoutMs,
		timeoutPersonalizedEnabled: false,
		timeoutMinMs: 1500,
		timeoutFactor: 1.5,
		timeoutSettingsSaveTimer: null,
		recentSessionsByMode: {char: [], code: []},
		selectedSessionIdByMode: {char: '', code: ''},
		panelFromStorageByMode: {char: null, code: null},
		trend7dRowsByMode: {char: [], code: []},
		trend7dStatusTextByMode: {char: '', code: ''},

		itemsWriter: null,
		pendingCharProgress: null,
		charProgressSaveTimer: null,
		charTargetSaveTimer: null,

		sessionByMode: {char: null, code: null},
		itemsByMode: {char: [], code: []},
		lastSummaryByMode: {char: null, code: null},
		lastMetricsByMode: {char: null, code: null},
		lastTopNByMode: {char: null, code: null},
		nextOrderIndexByMode: {char: 0, code: 0},
		currentItemByMode: {char: null, code: null},
		timeoutTimerByMode: {char: null, code: null},

		session: null,
		items: [],
		lastSummary: null,
		lastMetrics: null,
		lastTopN: null,

		codeUnitIndex: 0,
		codeCharacter: null,
		codeInput: '',
		codeFeedback: '',
		showCodeHint: true,
		showMetricsPanel: false,
		isOffline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
		charGifErrorChar: null,
		swStatusText: '',

		showTextarea: false,
		isStopWord,

		async init() {
			this.onModeChanged();
			this.initOfflineStatus();
			await this.initStorage();
			await this.getText();
			this.registerServiceWorker();
			this.checkLocalAiHealth();
			try {
				const p = typeof URLSearchParams === 'function' ? new URLSearchParams(location.search || '') : null;
				if (p) {
					const s = String(p.get('selftest') || '').trim().toLowerCase();
					if (s === 's04') {
						this.showMetricsPanel = true;
						setTimeout(() => this.runS04SelfTest(), 0);
					} else if (s === 's06') {
						this.showMetricsPanel = true;
						setTimeout(() => this.runS06SelfTest(), 0);
					} else if (s === 's07') {
						this.showMetricsPanel = true;
						setTimeout(() => this.runS07SelfTest(), 0);
					} else if (s === 's10') {
						this.showMetricsPanel = true;
						setTimeout(() => this.runS10SelfTest(), 0);
					} else if (s === 'all') {
						this.showMetricsPanel = true;
						setTimeout(async () => {
							await this.runS04SelfTest();
							await this.runS06SelfTest();
							await this.runS07SelfTest();
							await this.runS10SelfTest();
						}, 0);
					}
				}
			} catch (e) {
			}
		},

		async checkLocalAiHealth() {
			this.aiHealthStatusText = 'AI 检测中...';
			this.aiDeepseekProxyAvailable = false;
			this.aiEntryVisible = false;
			if (typeof fetch !== 'function') {
				this.aiHealthStatusText = 'AI 不可用';
				return;
			}
			const controller = typeof AbortController === 'function' ? new AbortController() : null;
			const timer = setTimeout(() => {
				try {
					controller?.abort();
				} catch (e) {
				}
			}, 800);
			try {
				const res = await fetch('/api/health', {method: 'GET', cache: 'no-store', signal: controller?.signal});
				if (!res.ok) {
					this.aiHealthStatusText = 'AI 不可用';
					return;
				}
				const data = await res.json();
				const ok = !!data?.ok;
				const deepseekProxy = !!data?.features?.deepseekProxy;
				this.aiDeepseekProxyAvailable = deepseekProxy;
				this.aiEntryVisible = deepseekProxy;
				this.aiHealthStatusText = ok && deepseekProxy ? 'AI 可用' : 'AI 不可用';
			} catch (e) {
				this.aiHealthStatusText = 'AI 不可用';
				this.aiDeepseekProxyAvailable = false;
				this.aiEntryVisible = false;
			} finally {
				clearTimeout(timer);
			}
		},

		async generateTextViaLocalServer(payload) {
			const controller = typeof AbortController === 'function' ? new AbortController() : null;
			const timer = setTimeout(() => {
				try {
					controller?.abort();
				} catch (e) {
				}
			}, 30000);
			try {
				const res = await fetch('/api/generate', {
					method: 'POST',
					headers: {'Content-Type': 'application/json'},
					body: JSON.stringify(payload),
					signal: controller?.signal
				});
				let data = null;
				try {
					data = await res.json();
				} catch (e) {
				}
				if (!res.ok || !data || data.ok !== true) {
					const err = data?.error || `http_${res.status}`;
					throw new Error(err);
				}
				return data;
			} finally {
				clearTimeout(timer);
			}
		},

		async generateAiTextForTodayPlan() {
			const mode = normalizeMode(this.mode);
			this.aiGenerateStatusText = '';
			this.aiGeneratedPreviewText = '';
			if (!this.aiDeepseekProxyAvailable) {
				this.aiGenerateStatusText = '生成失败：AI 不可用';
				return;
			}
			let plan = this.todayPlanByMode?.[mode] || null;
			if (!plan) {
				await this.generateTodayPlan();
				plan = this.todayPlanByMode?.[mode] || null;
			}
			if (!plan || !Array.isArray(plan.unitList) || plan.unitList.length === 0) {
				this.aiGenerateStatusText = '生成失败：今日计划为空';
				return;
			}
			const requiredUnits = plan.unitList.map(u => ({type: 'char', value: String(u || '')})).filter(u => u.value);
			const seedText = String(plan.content || this.buildTextFromUnitList(plan.unitList) || '');
			const length = Math.max(200, Math.min(5000, Math.round(plan.unitList.length * 6)));
			const payload = {
				mode,
				strategy: 'polish',
				topic: '生活',
				length,
				difficulty: {punctuationDensity: 'low', wordRatio: 0.2},
				constraints: {requiredUnits, coverageRequired: true},
				seedText
			};
			this.aiGenerateStatusText = 'AI 生成中...';
			let resp = null;
			try {
				resp = await this.generateTextViaLocalServer(payload);
			} catch (e) {
				this.aiGenerateStatusText = 'AI 生成失败，已回退模板文本';
				plan.content = seedText;
				plan.coverage = computeCoverage({requiredUnits: plan.unitList, content: seedText});
				this.todayPlanByMode[mode] = plan;
				return;
			}
			const content = String(resp?.content || '').trim();
			if (!content) {
				this.aiGenerateStatusText = 'AI 生成失败，已回退模板文本';
				plan.content = seedText;
				plan.coverage = computeCoverage({requiredUnits: plan.unitList, content: seedText});
				this.todayPlanByMode[mode] = plan;
				return;
			}
			const localCoverage = computeCoverage({requiredUnits: plan.unitList, content});
			if (localCoverage.coverageRate < 1) {
				this.aiGenerateStatusText = 'AI 覆盖不足，已回退模板文本';
				plan.content = seedText;
				plan.coverage = computeCoverage({requiredUnits: plan.unitList, content: seedText});
				this.todayPlanByMode[mode] = plan;
				this.aiGeneratedPreviewText = JSON.stringify({
					ok: true,
					textId: resp?.textId || null,
					meta: resp?.meta || null,
					localCoverage
				}, null, 2);
				return;
			}
			const textId = String(resp?.textId || makeId('t_ai'));
			const constraints = {
				schemaVersion: 1,
				mode,
				planId: plan.id,
				payload,
				responseMeta: resp?.meta || null,
				localCoverage
			};
			let saved = false;
			if (this.idbReady && !this.useLegacyLocalStorage && this.storage) {
				try {
					await this.storage.putText({id: textId, title: `AI 文本 ${mode}`, content, source: 'ai', constraints});
					saved = true;
				} catch (e) {
					saved = false;
				}
			}
			plan.content = content;
			plan.coverage = localCoverage;
			this.todayPlanByMode[mode] = plan;
			this.aiGeneratedPreviewText = JSON.stringify({
				ok: true,
				textId,
				saved,
				meta: resp?.meta || null,
				localCoverage
			}, null, 2);
			this.aiGenerateStatusText = saved ? 'AI 文本已生成并入库' : 'AI 文本已生成（入库失败）';
		},

		async initStorage() {
			this.storage = createStorage();
			try {
				await this.storage.open();
				this.idbReady = true;
				this.useLegacyLocalStorage = false;
				this.idbErrorText = '';
				this.itemsWriter = createBatchWriter({
					flushFn: async (batch) => {
						await this.storage.batchPutItems(batch);
					},
					flushMs: 200,
					maxBatch: 20
				});
				this.unitStatsWriter = createBatchWriter({
					flushFn: async (batch) => {
						await this.storage.batchPutUnitStats(batch);
					},
					flushMs: 500,
					maxBatch: 20
				});
				await this.maybeMigrateFromLocalStorage();
				await this.loadTimeoutSettings();
				await this.refreshSessionsFromStorage();
				await this.refreshDatasetStats();
				await this.refreshMappingCache();
				await this.loadUnitStatsCache();
				await this.loadS09Settings();
			} catch (e) {
				this.idbReady = false;
				this.useLegacyLocalStorage = true;
				this.idbErrorText = 'IndexedDB 初始化失败，已降级为 localStorage';
			}
		},

		async loadTimeoutSettings() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				return;
			}
			try {
				const [t, p, minMs, factor] = await Promise.all([
					this.storage.getSetting(timeoutDefaultMsKey),
					this.storage.getSetting(timeoutPersonalizedEnabledKey),
					this.storage.getSetting(timeoutMinMsKey),
					this.storage.getSetting(timeoutFactorKey)
				]);
				if (Number.isFinite(Number(t))) {
					this.timeoutDefaultMs = Math.max(0, Math.round(Number(t)));
				}
				if (typeof p === 'boolean') {
					this.timeoutPersonalizedEnabled = p;
				}
				if (Number.isFinite(Number(minMs))) {
					this.timeoutMinMs = Math.max(0, Math.round(Number(minMs)));
				}
				if (Number.isFinite(Number(factor))) {
					this.timeoutFactor = Math.max(0, Number(factor));
				}
			} catch (e) {
			}
		},

		scheduleSaveTimeoutSettings() {
			if (this.useLegacyLocalStorage || !this.idbReady || !this.storage) {
				return;
			}
			if (this.timeoutSettingsSaveTimer) {
				return;
			}
			this.timeoutSettingsSaveTimer = setTimeout(async () => {
				this.timeoutSettingsSaveTimer = null;
				try {
					await this.storage.batchPutSettings([
						{key: timeoutDefaultMsKey, value: Math.max(0, Math.round(Number(this.timeoutDefaultMs) || 0))},
						{key: timeoutPersonalizedEnabledKey, value: !!this.timeoutPersonalizedEnabled},
						{key: timeoutMinMsKey, value: Math.max(0, Math.round(Number(this.timeoutMinMs) || 0))},
						{key: timeoutFactorKey, value: Math.max(0, Number(this.timeoutFactor) || 0)}
					]);
				} catch (e) {
				}
			}, 300);
		},

		onTimeoutSettingsChanged() {
			this.timeoutDefaultMs = Math.max(0, Math.round(Number(this.timeoutDefaultMs) || 0));
			this.timeoutMinMs = Math.max(0, Math.round(Number(this.timeoutMinMs) || 0));
			this.timeoutFactor = Math.max(0, Number(this.timeoutFactor) || 0);
			this.scheduleSaveTimeoutSettings();
		},

		async loadUnitStatsCache() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.unitStatsById = {};
				return;
			}
			try {
				const rows = await this.storage.listAllUnitStats();
				const map = {};
				for (const r of rows || []) {
					if (r && typeof r.id === 'string' && r.id) {
						map[r.id] = r;
					}
				}
				this.unitStatsById = map;
			} catch (e) {
				this.unitStatsById = {};
			}
		},

		async flushUnitStatsQueue() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.unitStatsWriter) {
				return;
			}
			try {
				await this.unitStatsWriter.flushNow();
			} catch (e) {
			}
		},

		upsertUnitStatFromItem(item) {
			if (!item || item.result === 'skip') {
				return null;
			}
			if (item.unitType !== 'char' || typeof item.unitValue !== 'string' || !item.unitValue) {
				return null;
			}
			const id = unitStatId(item.unitType, item.unitValue);
			const now = Date.now();
			const existing = this.unitStatsById[id] || null;
			const base = existing ? {...existing} : {
				id,
				unitType: item.unitType,
				unitValue: item.unitValue,
				seenCount: 0,
				correctCount: 0,
				wrongCount: 0,
				timeoutCount: 0,
				repetitions: 0,
				intervalDays: 0,
				ef: 2.5,
				dueAt: null,
				recentRtMs: [],
				p90RtMs: null,
				lastSeenAt: null,
				updatedAt: null
			};
			base.seenCount = (base.seenCount ?? 0) + 1;
			base.lastSeenAt = now;
			if (item.result === 'correct') {
				base.correctCount = (base.correctCount ?? 0) + 1;
				if (typeof item.rtMs === 'number' && Number.isFinite(item.rtMs)) {
					const list = Array.isArray(base.recentRtMs) ? base.recentRtMs.slice() : [];
					list.push(Math.round(item.rtMs));
					while (list.length > 50) {
						list.shift();
					}
					base.recentRtMs = list;
					base.p90RtMs = calcP90Ms(list);
				}
			} else if (item.result === 'wrong') {
				base.wrongCount = (base.wrongCount ?? 0) + 1;
			} else if (item.result === 'timeout') {
				base.timeoutCount = (base.timeoutCount ?? 0) + 1;
			}
			const unitTimeoutMs = typeof item.timeoutMs === 'number' && Number.isFinite(item.timeoutMs)
				? item.timeoutMs
				: this.getTimeoutMetaForItem(item).timeoutMs;
			const quality = computeSrsQuality({result: item.result, rtMs: item.rtMs, unitTimeoutMs});
			const srs = updateSrsFields({
				repetitions: base.repetitions,
				intervalDays: base.intervalDays,
				ef: base.ef,
				quality
			});
			base.repetitions = srs.repetitions;
			base.intervalDays = srs.intervalDays;
			base.ef = srs.ef;
			base.dueAt = now + base.intervalDays * 86400000;
			base.updatedAt = now;
			this.unitStatsById[id] = base;
			if (this.idbReady && !this.useLegacyLocalStorage && this.unitStatsWriter) {
				this.unitStatsWriter.push(base);
			}
			return base;
		},

		applyTimeoutMetaToItem(item, meta) {
			if (!item || !meta) {
				return;
			}
			item.timeoutMs = meta.timeoutMs;
			item.timeoutSource = meta.source;
			item.timeoutExplain = meta.explain;
			const extra = item.extra && typeof item.extra === 'object' && !Array.isArray(item.extra) ? item.extra : {};
			extra.timeoutMs = meta.timeoutMs;
			extra.timeoutSource = meta.source;
			extra.timeoutExplain = meta.explain;
			item.extra = extra;
		},

		getTimeoutMetaForItem(item) {
			const defaultMs = Math.max(0, Math.round(Number(this.timeoutDefaultMs) || defaultTimeoutMs));
			const minMs = Math.max(0, Math.round(Number(this.timeoutMinMs) || 0));
			const factor = Math.max(0, Number(this.timeoutFactor) || 0);
			if (!this.timeoutPersonalizedEnabled || !item || item.unitType !== 'char' || typeof item.unitValue !== 'string' || !item.unitValue) {
				return {timeoutMs: defaultMs, source: 'default', explain: `默认 ${defaultMs}ms`};
			}
			const stat = this.unitStatsById[unitStatId(item.unitType, item.unitValue)] || null;
			const p90 = stat && typeof stat.p90RtMs === 'number' && Number.isFinite(stat.p90RtMs) ? stat.p90RtMs : null;
			if (!p90) {
				return {timeoutMs: defaultMs, source: 'default', explain: `默认 ${defaultMs}ms`};
			}
			const computed = Math.max(minMs, Math.round(p90 * factor));
			return {timeoutMs: computed, source: 'personalized', explain: `个性化 max(${minMs}, p90 ${p90} * ${factor})`};
		},

		async refreshDatasetStats() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				return;
			}
			try {
				const characters = await this.storage.listAllCharacters();
				const charMappings = await this.storage.listMappingsByType('char');
				const wordMappings = await this.storage.listMappingsByType('word');
				this.charactersCount = characters.length;
				this.mappingsCharCount = charMappings.length;
				this.mappingsWordCount = wordMappings.length;
				const tagSet = new Set();
				for (const c of characters) {
					for (const t of c.tags || []) {
						if (typeof t === 'string' && t.trim()) {
							tagSet.add(t.trim());
						}
					}
				}
				this.availableTags = Array.from(tagSet).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
			} catch (e) {
				this.datasetStatusText = '数据集统计读取失败';
			}
		},

		async refreshMappingCache() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.mappingCacheByChar = {};
				this.mappingCacheReady = false;
				return;
			}
			try {
				const charMappings = await this.storage.listMappingsByType('char');
				const map = {};
				for (const m of charMappings || []) {
					if (typeof m?.value === 'string' && m.value && typeof m?.code === 'string' && m.code) {
						map[m.value] = normalizeCodeInput(m.code);
					}
				}
				this.mappingCacheByChar = map;
				this.mappingCacheReady = true;
			} catch (e) {
				this.mappingCacheByChar = {};
				this.mappingCacheReady = false;
			}
		},

		async maybeMigrateFromLocalStorage() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				return;
			}
			const done = await this.storage.getSetting(s04MigrationKey);
			if (done) {
				return;
			}
			const legacyTarget = localStorage.getItem('target');
			const legacyProgressRaw = localStorage.getItem('progress');
			const legacyProgress = legacyProgressRaw ? Number(legacyProgressRaw) : null;
			const existing = await this.storage.getText(charTextId);
			if (!existing && legacyTarget) {
				await this.storage.putText({id: charTextId, title: '迁移文本', content: legacyTarget, source: 'legacy'});
			}
			if (legacyProgress !== null && Number.isFinite(legacyProgress)) {
				await this.storage.batchPutSettings([{key: charProgressKey, value: legacyProgress}]);
			}
			localStorage.removeItem('target');
			localStorage.removeItem('progress');
			await this.storage.batchPutSettings([{key: s04MigrationKey, value: true}]);
		},

		persistSession(session) {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				return;
			}
			this.storage.putSession({...session}).catch(() => {
				this.persistStatusText = '会话保存失败';
			});
		},

		persistItem(item) {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.itemsWriter) {
				return;
			}
			this.itemsWriter.push({...item});
		},

		async flushPersistQueue() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.itemsWriter) {
				return;
			}
			try {
				await this.itemsWriter.flushNow();
			} catch (e) {
				this.persistStatusText = '写入队列 flush 失败';
			}
		},

		async refreshSessionsFromStorage() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				return;
			}
			try {
				const sessions = await this.storage.listSessions(50);
				const byMode = {char: [], code: []};
				for (const s of sessions) {
					const m = normalizeMode(s.mode);
					byMode[m].push(s);
				}
				this.recentSessionsByMode = byMode;
				for (const m of ['char', 'code']) {
					if (!this.selectedSessionIdByMode[m] && byMode[m].length > 0) {
						this.selectedSessionIdByMode[m] = byMode[m][0].id;
					}
				}
			} catch (e) {
				this.persistStatusText = '读取会话列表失败';
			}
		},

		async refreshPanelFromStorage() {
			const mode = normalizeMode(this.mode);
			await this.refreshSessionsFromStorage();
			await this.loadPanelSessionFromStorage(mode, this.selectedSessionIdByMode[mode] || null);
			await this.refreshTrend7dFromStorage(mode);
		},

		async refreshTrend7dFromStorage(mode) {
			const m = normalizeMode(mode);
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.trend7dRowsByMode[m] = [];
				this.trend7dStatusTextByMode[m] = '';
				return;
			}
			this.trend7dStatusTextByMode[m] = '趋势计算中...';
			try {
				const todayStart = startOfLocalDayMs(Date.now());
				const windowStart = todayStart - 6 * 86400000;
				const windowEnd = todayStart + 86400000;
				const sessions = await this.storage.listSessions(500);
				const picked = (sessions || []).filter(s => normalizeMode(s?.mode) === m && typeof s?.startedAt === 'number' && s.startedAt >= windowStart && s.startedAt < windowEnd);

				const dayOrder = [];
				const dayMap = {};
				for (let i = 0; i < 7; i++) {
					const dayStartMs = windowStart + i * 86400000;
					const key = dateKeyLocal(dayStartMs);
					dayOrder.push(key);
					dayMap[key] = {
						dateKey: key,
						dayStartMs,
						attempted: 0,
						correct: 0,
						wrong: 0,
						timeout: 0,
						durationMinutes: 0
					};
				}

				for (const s of picked) {
					const key = dateKeyLocal(s.startedAt);
					const acc = dayMap[key];
					if (!acc) continue;
					let items = [];
					try {
						items = await this.storage.listItemsBySessionId(s.id);
					} catch (e) {
						items = [];
					}
					let inferredEndedAt = null;
					for (const it of items || []) {
						if (!it || it.result === 'skip') continue;
						acc.attempted += 1;
						if (it.result === 'correct') {
							acc.correct += 1;
						} else if (it.result === 'wrong') {
							acc.wrong += 1;
						} else if (it.result === 'timeout') {
							acc.timeout += 1;
						}
						const ts = typeof it.endedAt === 'number' && Number.isFinite(it.endedAt)
							? it.endedAt
							: (typeof it.startedAt === 'number' && Number.isFinite(it.startedAt) ? it.startedAt : null);
						if (ts !== null && (inferredEndedAt === null || ts > inferredEndedAt)) {
							inferredEndedAt = ts;
						}
					}
					const endedAt = typeof s.endedAt === 'number' && Number.isFinite(s.endedAt)
						? s.endedAt
						: (inferredEndedAt !== null ? inferredEndedAt : s.startedAt);
					const durationMinutes = Math.max(0.001, (Math.max(endedAt, s.startedAt) - s.startedAt) / 60000);
					acc.durationMinutes += durationMinutes;
				}

				const rows = dayOrder.map(k => {
					const d = dayMap[k];
					const attempted = d.attempted;
					const durationMinutes = Math.max(0.001, d.durationMinutes);
					return {
						dateKey: d.dateKey,
						dayStartMs: d.dayStartMs,
						counts: {attempted, correct: d.correct, wrong: d.wrong, timeout: d.timeout},
						metrics: {
							accuracy: attempted === 0 ? 0 : d.correct / attempted,
							cpm: d.correct / durationMinutes,
							timeoutRate: attempted === 0 ? 0 : d.timeout / attempted
						}
					};
				});
				this.trend7dRowsByMode[m] = rows;
				this.trend7dStatusTextByMode[m] = '';
			} catch (e) {
				this.trend7dRowsByMode[m] = [];
				this.trend7dStatusTextByMode[m] = '趋势读取失败';
			}
		},

		async loadS09Settings() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.s09MasteryRules = null;
				this.s09Achievements = null;
				return;
			}
			let rules = null;
			try {
				const raw = await this.storage.getSetting(s09MasteryRulesKey);
				if (raw && typeof raw === 'object' && raw.schemaVersion === 1) {
					rules = raw;
				}
			} catch (e) {
			}
			if (!rules) {
				rules = {
					schemaVersion: 1,
					windowDays: 30,
					minRecentCorrectRate: 0.95,
					minRepetitions: 3,
					minRecentAttempts: 20,
					maxP90RtMsFactorOfTimeoutDefault: 1.0
				};
				try {
					await this.storage.batchPutSettings([{key: s09MasteryRulesKey, value: rules}]);
				} catch (e) {
				}
			}
			this.s09MasteryRules = rules;

			let achievements = null;
			try {
				const raw = await this.storage.getSetting(s09AchievementsKey);
				if (raw && typeof raw === 'object' && raw.schemaVersion === 1) {
					achievements = raw;
				}
			} catch (e) {
			}
			if (!achievements) {
				achievements = {schemaVersion: 1, unlocked: {}};
				try {
					await this.storage.batchPutSettings([{key: s09AchievementsKey, value: achievements}]);
				} catch (e) {
				}
			}
			this.s09Achievements = achievements;
		},

		async saveS09Achievements() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				return;
			}
			const a = this.s09Achievements;
			if (!a || typeof a !== 'object' || a.schemaVersion !== 1) {
				return;
			}
			try {
				await this.storage.batchPutSettings([{key: s09AchievementsKey, value: a}]);
			} catch (e) {
			}
		},

		async listRecentItemsForS09({days, limitSessions, limitItems}) {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				return [];
			}
			const windowDays = Math.max(1, Math.round(Number(days) || 30));
			const since = Date.now() - windowDays * 86400000;
			const sessionsLimit = Math.max(10, Math.round(Number(limitSessions) || 200));
			const itemsLimit = Math.max(100, Math.round(Number(limitItems) || 5000));
			let sessions = [];
			try {
				sessions = await this.storage.listSessions(sessionsLimit);
			} catch (e) {
				return [];
			}
			const picked = (sessions || []).filter(s => typeof s?.startedAt === 'number' && s.startedAt >= since);
			const out = [];
			for (const s of picked) {
				let items = [];
				try {
					items = await this.storage.listItemsBySessionId(s.id);
				} catch (e) {
					items = [];
				}
				for (const it of items || []) {
					if (!it || it.result === 'skip') continue;
					if (typeof it.unitValue !== 'string' || !it.unitValue) continue;
					out.push({
						unitType: it.unitType || 'char',
						unitValue: it.unitValue,
						result: it.result,
						rtMs: it.rtMs,
						startedAt: it.startedAt ?? s.startedAt
					});
					if (out.length >= itemsLimit) {
						return out;
					}
				}
			}
			return out;
		},

		getS09TargetCharSetForMode(mode, characters) {
			const pickedMode = normalizeMode(mode);
			const selectedTags = (this.selectedTags || []).map(t => String(t));
			const list = (characters || []).filter(c => c && typeof c.char === 'string' && c.char);
			const filtered = selectedTags.length === 0
				? list
				: list.filter(c => {
					const tags = Array.isArray(c.tags) ? c.tags : [];
					for (const t of tags) {
						if (selectedTags.includes(t)) {
							return true;
						}
					}
					return false;
				});
			const set = new Set();
			for (const c of filtered) {
				const ch = c.char;
				if (pickedMode === 'code') {
					if (!this.getExpectedCodeByChar(ch)) {
						continue;
					}
				}
				set.add(ch);
			}
			return set;
		},

		isS09MasteredChar({stat, recent, rules, timeoutDefaultMs}) {
			if (!stat || stat.unitType !== 'char' || typeof stat.unitValue !== 'string' || !stat.unitValue) {
				return false;
			}
			const r = rules && typeof rules === 'object' ? rules : {};
			const minRep = Math.max(0, Math.round(Number(r.minRepetitions) || 3));
			const minAttempts = Math.max(1, Math.round(Number(r.minRecentAttempts) || 20));
			const minCorrectRate = Math.max(0, Math.min(1, Number(r.minRecentCorrectRate) || 0.95));
			const factor = Math.max(0, Number(r.maxP90RtMsFactorOfTimeoutDefault) || 1.0);
			const maxP90 = Math.max(0, Math.round((Number(timeoutDefaultMs) || defaultTimeoutMs) * factor));

			if ((stat.repetitions ?? 0) < minRep) {
				return false;
			}
			const attempted = recent?.attempted ?? 0;
			const correct = recent?.correct ?? 0;
			if (attempted < minAttempts) {
				return false;
			}
			const recentCorrectRate = attempted === 0 ? 0 : correct / attempted;
			if (recentCorrectRate < minCorrectRate) {
				return false;
			}
			const p90 = typeof stat.p90RtMs === 'number' && Number.isFinite(stat.p90RtMs) ? stat.p90RtMs : null;
			if (!p90 || p90 > maxP90) {
				return false;
			}
			return true;
		},

		computeS09StreakAndDuration(sessions) {
			const list = Array.isArray(sessions) ? sessions : [];
			const daySet = new Set();
			let totalMs = 0;
			for (const s of list) {
				if (!s || typeof s.startedAt !== 'number') continue;
				daySet.add(dateKeyLocal(s.startedAt));
				if (typeof s.endedAt === 'number' && Number.isFinite(s.endedAt) && s.endedAt >= s.startedAt) {
					totalMs += (s.endedAt - s.startedAt);
				}
			}
			let streak = 0;
			let cursor = startOfLocalDayMs(Date.now());
			for (let guard = 0; guard < 3650; guard++) {
				const key = dateKeyLocal(cursor);
				if (!daySet.has(key)) {
					break;
				}
				streak += 1;
				cursor -= 86400000;
			}
			return {streakDays: streak, totalMinutes: totalMs / 60000};
		},

		computeS09DueCountForDay({dayStartMs, dayEndMs, targetSet}) {
			const start = Number(dayStartMs) || 0;
			const end = Number(dayEndMs) || 0;
			const set = targetSet instanceof Set ? targetSet : null;
			let n = 0;
			for (const s of Object.values(this.unitStatsById || {})) {
				if (!s || s.unitType !== 'char' || typeof s.unitValue !== 'string' || !s.unitValue) continue;
				if (set && !set.has(s.unitValue)) continue;
				if (typeof s.dueAt !== 'number' || !Number.isFinite(s.dueAt)) continue;
				if (s.dueAt >= start && s.dueAt < end) {
					n += 1;
				}
			}
			return n;
		},

		async refreshS09Progress() {
			this.s09ProgressStatusText = 'S09 统计中...';
			this.s09ProgressPreviewText = '';
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.s09ProgressStatusText = 'S09 不可用：IndexedDB 不可用';
				return;
			}
			if (!this.s09MasteryRules || !this.s09Achievements) {
				await this.loadS09Settings();
			}
			const rules = this.s09MasteryRules || null;
			const mode = normalizeMode(this.mode);
			let characters = [];
			let sessions = [];
			try {
				[characters, sessions] = await Promise.all([
					this.storage.listAllCharacters(),
					this.storage.listSessions(2000)
				]);
			} catch (e) {
				this.s09ProgressStatusText = 'S09 统计失败：读取数据错误';
				return;
			}
			const targetSet = this.getS09TargetCharSetForMode(mode, characters);

			const recentItems = await this.listRecentItemsForS09({days: rules?.windowDays ?? 30, limitSessions: 200, limitItems: 5000});
			const recentByChar = {};
			for (const it of recentItems) {
				if (!it || it.unitType !== 'char') continue;
				const ch = it.unitValue;
				if (!ch || !targetSet.has(ch)) continue;
				if (!recentByChar[ch]) {
					recentByChar[ch] = {attempted: 0, correct: 0};
				}
				recentByChar[ch].attempted += 1;
				if (it.result === 'correct') {
					recentByChar[ch].correct += 1;
				}
			}

			let trained = 0;
			let mastered = 0;
			for (const ch of targetSet) {
				const stat = this.unitStatsById?.[unitStatId('char', ch)] || null;
				if (!stat) continue;
				if ((stat.seenCount ?? 0) > 0) {
					trained += 1;
				}
				const recent = recentByChar[ch] || {attempted: 0, correct: 0};
				if (this.isS09MasteredChar({stat, recent, rules, timeoutDefaultMs: this.timeoutDefaultMs})) {
					mastered += 1;
				}
			}
			const total = targetSet.size;
			const coverageTrained = total === 0 ? 0 : trained / total;
			const coverageMastered = total === 0 ? 0 : mastered / total;

			const {streakDays, totalMinutes} = this.computeS09StreakAndDuration(sessions);

			const unlocked = this.s09Achievements?.unlocked && typeof this.s09Achievements.unlocked === 'object' ? this.s09Achievements.unlocked : {};
			const now = Date.now();
			const milestones = [100, 500, 1000, 2000, 4000];
			for (const m of milestones) {
				const id = `mastered_${m}`;
				if (!unlocked[id] && mastered >= m) {
					unlocked[id] = now;
				}
			}
			const streakTargets = [3, 7, 30];
			for (const d of streakTargets) {
				const id = `streak_${d}`;
				if (!unlocked[id] && streakDays >= d) {
					unlocked[id] = now;
				}
			}
			const todayStartMs = startOfLocalDayMs(Date.now());
			const todayEndMs = todayStartMs + 86400000;
			const todaySessions = (sessions || []).filter(s => typeof s?.startedAt === 'number' && s.startedAt >= todayStartMs && s.startedAt < todayEndMs);
			let attemptedToday = 0;
			for (const s of todaySessions) {
				let items = [];
				try {
					items = await this.storage.listItemsBySessionId(s.id);
				} catch (e) {
					items = [];
				}
				for (const it of items || []) {
					if (it && it.result !== 'skip') {
						attemptedToday += 1;
					}
				}
			}
			const dailyGoalAttempted = Math.max(1, Math.round(Number(this.dailyPlanSize) || 0));
			if (!unlocked.daily_goal && attemptedToday >= dailyGoalAttempted) {
				unlocked.daily_goal = now;
			}
			this.s09Achievements.unlocked = unlocked;
			await this.saveS09Achievements();

			this.s09ProgressPreviewText = JSON.stringify({
				schemaVersion: 1,
				mode,
				windowDays: rules?.windowDays ?? 30,
				targetTotal: total,
				trained,
				mastered,
				coverageTrained,
				coverageMastered,
				streakDays,
				totalMinutes,
				attemptedToday,
				dailyGoalAttempted,
				unlockedCount: Object.keys(unlocked).length
			}, null, 2);
			this.s09AchievementsPreviewText = JSON.stringify(this.s09Achievements, null, 2);
			this.s09ProgressStatusText = `进度：已训练 ${trained}/${total}，已掌握 ${mastered}/${total}，连续 ${streakDays} 天`;
		},

		async generateS09PrescriptionFromSession({mode, session, items}) {
			this.s09PrescriptionText = '';
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				return;
			}
			const pickedMode = normalizeMode(mode);
			const list = Array.isArray(items) ? items : [];
			let characters = [];
			try {
				characters = await this.storage.listAllCharacters();
			} catch (e) {
				characters = [];
			}
			const targetSet = this.getS09TargetCharSetForMode(pickedMode, characters);
			const now = Date.now();
			const tomorrowStart = startOfLocalDayMs(now) + 86400000;
			const tomorrowEnd = tomorrowStart + 86400000;
			const dueTomorrowCount = this.computeS09DueCountForDay({dayStartMs: tomorrowStart, dayEndMs: tomorrowEnd, targetSet});
			const topN = computeWeakTopN(list, 5);
			const attempted = list.filter(i => i && i.result !== 'skip').length;
			const endedAt = typeof session?.endedAt === 'number' && Number.isFinite(session.endedAt) ? session.endedAt : now;
			const startedAt = typeof session?.startedAt === 'number' && Number.isFinite(session.startedAt) ? session.startedAt : now;
			const durationSeconds = Math.max(0, (endedAt - startedAt) / 1000);
			const secondsPerUnit = attempted > 0 ? durationSeconds / attempted : 0;
			const baseSize = Math.max(1, Math.round(Number(this.dailyPlanSize) || 0));
			const recommendedSize = Math.max(1, Math.min(baseSize, dueTomorrowCount + Math.max(10, Math.round(baseSize * 0.3))));
			const estimatedMinutes = secondsPerUnit > 0 ? (recommendedSize * secondsPerUnit) / 60 : null;
			this.s09PrescriptionText = JSON.stringify({
				schemaVersion: 1,
				generatedAt: now,
				mode: pickedMode,
				weakTopN: topN,
				dueTomorrowCount,
				recommendedSize,
				estimatedMinutes
			}, null, 2);
		},

		async loadPanelSessionFromStorage(mode, sessionId) {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				return;
			}
			const sid = sessionId || this.recentSessionsByMode[mode]?.[0]?.id;
			if (!sid) {
				this.panelFromStorageByMode[mode] = null;
				return;
			}
			try {
				const sessions = this.recentSessionsByMode[mode] || [];
				const session = sessions.find(s => s.id === sid) || sessions[0];
				if (!session) {
					this.panelFromStorageByMode[mode] = null;
					return;
				}
				const items = await this.storage.listItemsBySessionId(session.id);
				const metrics = computeSessionMetrics({session, items});
				const topN = computeWeakTopN(items);
				this.panelFromStorageByMode[mode] = {session, metrics, topN};
			} catch (e) {
				this.persistStatusText = '读取会话条目失败';
			}
		},

		onPanelSessionChanged() {
			const mode = normalizeMode(this.mode);
			this.loadPanelSessionFromStorage(mode, this.selectedSessionIdByMode[mode] || null);
		},

		downloadJson(filename, obj) {
			const json = JSON.stringify(obj, null, 2);
			const blob = new Blob([json], {type: 'application/json;charset=utf-8'});
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			a.download = filename;
			document.body.appendChild(a);
			a.click();
			a.remove();
			URL.revokeObjectURL(url);
		},

		async exportData() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.exportStatusText = '导出失败：IndexedDB 不可用';
				return;
			}
			try {
				await this.flushUnitStatsQueue();
				await this.flushPersistQueue();
				const {settings, texts, sessions, items, characters, mappings, words, unitStats} = await this.storage.exportAll();
				const exportedAt = Date.now();
				const payload = {
					meta: {schemaVersion: 1, exportedAt},
					schemaVersion: 1,
					exportedAt,
					settings,
					texts,
					sessions,
					items,
					characters,
					mappings,
					words,
					unitStats
				};
				const t = new Date(payload.exportedAt);
				const pad2 = (n) => String(n).padStart(2, '0');
				const filename = `86wubi_export_${t.getFullYear()}${pad2(t.getMonth() + 1)}${pad2(t.getDate())}_${pad2(t.getHours())}${pad2(t.getMinutes())}${pad2(t.getSeconds())}.json`;
				this.downloadJson(filename, payload);
				this.exportStatusText = '导出成功';
			} catch (e) {
				this.exportStatusText = '导出失败：数据读取错误';
			}
		},

		openImportPicker() {
			const el = this.$refs?.importFile;
			if (el) {
				el.value = '';
				el.click();
			}
		},

		async onImportFileChange(event) {
			const file = event?.target?.files?.[0];
			if (!file) {
				return;
			}
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.exportStatusText = '导入失败：IndexedDB 不可用';
				return;
			}
			try {
				const text = await file.text();
				const payload = JSON.parse(text);
				const version = payload?.schemaVersion ?? payload?.meta?.schemaVersion ?? null;
				if (version !== 1) {
					this.exportStatusText = '导入失败：版本不兼容';
					return;
				}
				const settings = payload.settings || payload.data?.settings || [];
				const texts = payload.texts || payload.data?.texts || [];
				const sessions = payload.sessions || payload.data?.sessions || [];
				const items = payload.items || payload.data?.items || [];
				const characters = payload.characters || payload.data?.characters || [];
				const mappings = payload.mappings || payload.data?.mappings || [];
				const words = payload.words || payload.data?.words || [];
				const unitStats = payload.unitStats || payload.data?.unitStats || [];
				await this.storage.importAll({settings, texts, sessions, items, characters, mappings, words, unitStats});
				await this.loadTimeoutSettings();
				await this.refreshSessionsFromStorage();
				await this.refreshPanelFromStorage();
				await this.refreshDatasetStats();
				await this.refreshMappingCache();
				await this.loadUnitStatsCache();
				this.exportStatusText = '导入成功';
			} catch (e) {
				this.exportStatusText = '导入失败：文件格式错误';
			}
		},

		openCharactersImportPicker() {
			const el = this.$refs?.charactersFile;
			if (el) {
				el.value = '';
				el.click();
			}
		},

		openMappingsImportPicker() {
			const el = this.$refs?.mappingsFile;
			if (el) {
				el.value = '';
				el.click();
			}
		},

		async onCharactersFileChange(event) {
			const file = event?.target?.files?.[0];
			if (!file) {
				return;
			}
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.datasetStatusText = '导入失败：IndexedDB 不可用';
				return;
			}
			const ok = confirm('请确认你对导入字库拥有合法使用权。');
			if (!ok) {
				this.datasetStatusText = '已取消导入';
				return;
			}
			try {
				const text = await readFileAsText(file);
				const {rows, error} = parseCharactersDataset({text, filename: file.name});
				if (error) {
					this.datasetStatusText = `导入失败：${error}`;
					return;
				}
				await this.storage.batchPutCharacters(rows);
				await this.refreshDatasetStats();
				this.datasetStatusText = `字库导入成功：${rows.length} 条`;
			} catch (e) {
				this.datasetStatusText = '导入失败：读取或入库错误';
			}
		},

		async onMappingsFileChange(event) {
			const file = event?.target?.files?.[0];
			if (!file) {
				return;
			}
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.datasetStatusText = '导入失败：IndexedDB 不可用';
				return;
			}
			const ok = confirm('请确认你对导入编码映射拥有合法使用权。');
			if (!ok) {
				this.datasetStatusText = '已取消导入';
				return;
			}
			try {
				const text = await readFileAsText(file);
				const {rows, error} = parseMappingsDataset({text, filename: file.name});
				if (error) {
					this.datasetStatusText = `导入失败：${error}`;
					return;
				}
				await this.storage.batchPutMappings(rows);
				await this.refreshDatasetStats();
				await this.refreshMappingCache();
				this.datasetStatusText = `编码映射导入成功：${rows.length} 条`;
			} catch (e) {
				this.datasetStatusText = '导入失败：读取或入库错误';
			}
		},

		async generateTrainingUnitList() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.datasetStatusText = '生成失败：IndexedDB 不可用';
				return;
			}
			try {
				const characters = await this.storage.listAllCharacters();
				const selectedTags = (this.selectedTags || []).map(t => String(t));
				const filtered = characters.filter(c => {
					if (!selectedTags.length) {
						return true;
					}
					const tags = Array.isArray(c.tags) ? c.tags : [];
					for (const t of tags) {
						if (selectedTags.includes(t)) {
							return true;
						}
					}
					return false;
				});
				filtered.sort((a, b) => {
					const ar = typeof a.freqRank === 'number' ? a.freqRank : Number.POSITIVE_INFINITY;
					const br = typeof b.freqRank === 'number' ? b.freqRank : Number.POSITIVE_INFINITY;
					if (ar !== br) {
						return ar - br;
					}
					return String(a.char).localeCompare(String(b.char), 'zh-Hans-CN');
				});
				const n = Math.max(0, Number(this.newUnitsPerDay) || 0);
				const units = filtered.slice(0, n).map(c => c.char).filter(Boolean);
				this.generatedUnitList = units;
				this.generatedUnitPreviewText = this.buildTextFromUnitList(units);
				this.datasetStatusText = `已生成集合：${units.length} 个`;
			} catch (e) {
				this.datasetStatusText = '生成失败：读取字库错误';
			}
		},

		buildTextFromUnitList(units) {
			const list = units || [];
			const parts = [];
			for (let i = 0; i < list.length; i++) {
				parts.push(list[i]);
				if ((i + 1) % 40 === 0) {
					parts.push('\n');
				}
			}
			return parts.join('');
		},

		async applyGeneratedToCharMode() {
			const text = this.buildTextFromUnitList(this.generatedUnitList || []);
			if (!text) {
				this.datasetStatusText = '应用失败：集合为空';
				return;
			}
			this.mode = 'char';
			this.onModeChanged();
			this.target = text;
			this.progress = 0;
			this.syncModeState();
			this.scheduleSaveCharTarget();
			this.scheduleSaveCharProgress(0);
			this.datasetStatusText = '已应用到字符模式文本';
		},

		async startCharTrainingWithGeneratedUnits() {
			await this.applyGeneratedToCharMode();
			this.startSession();
		},

		getExpectedCodeByChar(ch) {
			const c = String(ch || '');
			if (!c) {
				return '';
			}
			return this.mappingCacheByChar?.[c] || codeDemoMap[c] || '';
		},

		getCodeUnitAtIndex(index) {
			const list = this.codeUnitList && this.codeUnitList.length ? this.codeUnitList : null;
			if (list) {
				return list[index % list.length] || null;
			}
			return codeDemoPairs[index % codeDemoPairs.length][0];
		},

		startCodeTrainingWithGeneratedUnits() {
			const units = (this.generatedUnitList || []).filter(Boolean);
			if (!units.length) {
				this.datasetStatusText = '开始失败：集合为空';
				return;
			}
			const filtered = units.filter(u => !!this.getExpectedCodeByChar(u));
			if (!filtered.length) {
				this.datasetStatusText = '开始失败：集合内无可用编码数据';
				return;
			}
			this.codeUnitList = filtered;
			this.mode = 'code';
			this.onModeChanged();
			this.startSession();
		},

		getUnitListForCodeMode(units) {
			const list = Array.isArray(units) ? units.map(u => String(u || '')).filter(Boolean) : [];
			return list.filter(u => !!this.getExpectedCodeByChar(u));
		},

		async listRecentAttemptedItemsByMode({mode, targetN}) {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				return [];
			}
			const pickedMode = normalizeMode(mode);
			const n = Math.max(1, Math.round(Number(targetN) || 200));
			try {
				const sessions = await this.storage.listSessions(120);
				const pickedSessions = (sessions || []).filter(s => normalizeMode(s.mode) === pickedMode);
				const attempted = [];
				for (const s of pickedSessions) {
					const items = await this.storage.listItemsBySessionId(s.id);
					for (const it of items || []) {
						if (it && it.result !== 'skip') {
							attempted.push(it);
						}
					}
					if (attempted.length >= n) {
						break;
					}
				}
				return attempted.slice(-n);
			} catch (e) {
				return [];
			}
		},

		async generateTodayPlan() {
			const mode = normalizeMode(this.mode);
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.todayPlanStatusText = '生成失败：IndexedDB 不可用';
				return;
			}
			try {
				const now = Date.now();
				const size = Math.max(1, Math.round(Number(this.dailyPlanSize) || 0));
				const dueRows = Object.values(this.unitStatsById || {}).filter(s => s && s.unitType === 'char' && typeof s.unitValue === 'string' && s.unitValue);
				const dueUnits = dueRows
					.filter(s => typeof s.dueAt === 'number' && Number.isFinite(s.dueAt) && s.dueAt <= now)
					.sort((a, b) => (a.dueAt ?? 0) - (b.dueAt ?? 0))
					.map(s => s.unitValue);

				const recent = await this.listRecentAttemptedItemsByMode({mode, targetN: this.weakUnitsRecentN});
				const weakSummary = this.computeWeakUnitsSummary(recent);
				const weakUnits = (weakSummary.weakUnits || []).map(u => u?.unitValue).filter(Boolean);

				const characters = await this.storage.listAllCharacters();
				const selectedTags = (this.selectedTags || []).map(t => String(t));
				const filtered = (characters || []).filter(c => {
					if (!selectedTags.length) {
						return true;
					}
					const tags = Array.isArray(c.tags) ? c.tags : [];
					for (const t of tags) {
						if (selectedTags.includes(t)) {
							return true;
						}
					}
					return false;
				});
				filtered.sort((a, b) => {
					const ar = typeof a.freqRank === 'number' ? a.freqRank : Number.POSITIVE_INFINITY;
					const br = typeof b.freqRank === 'number' ? b.freqRank : Number.POSITIVE_INFINITY;
					if (ar !== br) {
						return ar - br;
					}
					return String(a.char).localeCompare(String(b.char), 'zh-Hans-CN');
				});
				const newCandidates = [];
				for (const c of filtered) {
					const ch = c?.char;
					if (!ch) continue;
					const id = unitStatId('char', ch);
					const stat = this.unitStatsById?.[id] || null;
					if (stat && (stat.seenCount ?? 0) > 0) continue;
					newCandidates.push(ch);
					if (newCandidates.length >= Math.max(60, Number(this.newUnitsPerDay) || 20)) {
						break;
					}
				}
				let dueList = dueUnits;
				let weakList = weakUnits;
				let newList = newCandidates;
				if (mode === 'code') {
					dueList = this.getUnitListForCodeMode(dueList);
					weakList = this.getUnitListForCodeMode(weakList);
					newList = this.getUnitListForCodeMode(newList);
				}
				const plan = generateDailyPlan({dueUnits: dueList, weakUnits: weakList, newUnits: newList, size});
				const content = this.buildTextFromUnitList(plan.unitList);
				const coverage = computeCoverage({requiredUnits: plan.unitList, content});
				this.todayPlanByMode[mode] = {...plan, content, coverage};
				this.todayPlanPreviewByMode[mode] = JSON.stringify({
					id: plan.id,
					mode,
					size,
					explainSummary: plan.explainSummary,
					unitList: plan.unitList,
					coverage
				}, null, 2);
				this.todayPlanStatusText = coverage.coverageRate === 1 ? '已生成今日计划（覆盖 100%）' : '生成失败：覆盖不足';
			} catch (e) {
				this.todayPlanStatusText = '生成失败';
			}
		},

		async startTodayPlan() {
			const mode = normalizeMode(this.mode);
			const plan = this.todayPlanByMode?.[mode] || null;
			if (!plan) {
				await this.generateTodayPlan();
			}
			const p = this.todayPlanByMode?.[mode] || null;
			if (!p || !Array.isArray(p.unitList) || p.unitList.length === 0) {
				this.todayPlanStatusText = '开始失败：计划为空';
				return;
			}
			if (mode === 'char') {
				this.pendingPlanIdByMode.char = p.id;
				this.mode = 'char';
				this.onModeChanged();
				this.target = p.content || this.buildTextFromUnitList(p.unitList);
				this.progress = 0;
				this.syncModeState();
				this.scheduleSaveCharTarget();
				this.scheduleSaveCharProgress(0);
				await this.startSession();
				this.todayPlanStatusText = '已开始今日计划（字符模式）';
				return;
			}
			const unitList = this.getUnitListForCodeMode(p.unitList);
			if (!unitList.length) {
				this.todayPlanStatusText = '开始失败：计划内无可用编码';
				return;
			}
			this.pendingPlanIdByMode.code = p.id;
			this.codeUnitList = unitList;
			this.mode = 'code';
			this.onModeChanged();
			await this.startSession();
			this.todayPlanStatusText = '已开始今日计划（编码模式）';
		},

		async generateWeakUnits() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.weakUnitsPreviewText = '生成失败：IndexedDB 不可用';
				return;
			}
			const mode = normalizeMode(this.mode);
			const targetN = Math.max(1, Math.round(Number(this.weakUnitsRecentN) || 200));
			try {
				const sessions = await this.storage.listSessions(120);
				const pickedSessions = (sessions || []).filter(s => normalizeMode(s.mode) === mode);
				const attempted = [];
				for (const s of pickedSessions) {
					const items = await this.storage.listItemsBySessionId(s.id);
					for (const it of items || []) {
						if (it && it.result !== 'skip') {
							attempted.push(it);
						}
					}
					if (attempted.length >= targetN) {
						break;
					}
				}
				const recent = attempted.slice(-targetN);
				const summary = this.computeWeakUnitsSummary(recent);
				this.weakUnitsPreviewText = JSON.stringify({
					schemaVersion: 1,
					mode,
					generatedAt: Date.now(),
					recentN: recent.length,
					weakUnits: summary.weakUnits,
					byReason: summary.byReason
				}, null, 2);
			} catch (e) {
				this.weakUnitsPreviewText = '生成失败：读取会话/条目错误';
			}
		},

		computeWeakUnitsSummary(items) {
			const attempted = (items || []).filter(i => i && i.result !== 'skip');
			const per = {};
			for (const it of attempted) {
				const unitValue = it.unitValue || '';
				if (!unitValue) {
					continue;
				}
				if (!per[unitValue]) {
					per[unitValue] = {unitType: it.unitType || 'char', unitValue, attempted: 0, wrong: 0, timeout: 0, correct: 0, rtSum: 0, rtCount: 0};
				}
				const u = per[unitValue];
				u.attempted += 1;
				if (it.result === 'wrong') {
					u.wrong += 1;
				} else if (it.result === 'timeout') {
					u.timeout += 1;
				} else if (it.result === 'correct') {
					u.correct += 1;
					if (typeof it.rtMs === 'number' && Number.isFinite(it.rtMs)) {
						u.rtSum += it.rtMs;
						u.rtCount += 1;
					}
				}
			}
			const units = Object.values(per);
			const errorTop = units
				.filter(u => u.attempted >= 3)
				.map(u => ({unitType: u.unitType, unitValue: u.unitValue, errorRate: (u.wrong + u.timeout) / u.attempted, attempted: u.attempted, wrong: u.wrong, timeout: u.timeout}))
				.sort((a, b) => b.errorRate - a.errorRate)
				.slice(0, 10);
			const timeoutTop = units
				.filter(u => u.attempted >= 3)
				.map(u => ({unitType: u.unitType, unitValue: u.unitValue, timeoutRate: u.timeout / u.attempted, attempted: u.attempted, timeout: u.timeout}))
				.sort((a, b) => b.timeoutRate - a.timeoutRate)
				.slice(0, 10);
			const rtTop = units
				.filter(u => u.rtCount >= 3)
				.map(u => ({unitType: u.unitType, unitValue: u.unitValue, avgRtMs: u.rtSum / u.rtCount, rtCount: u.rtCount}))
				.sort((a, b) => b.avgRtMs - a.avgRtMs)
				.slice(0, 10);

			const merged = {};
			for (const x of errorTop) {
				merged[`${x.unitType}:${x.unitValue}`] = {unitType: x.unitType, unitValue: x.unitValue, reasons: ['high_error_rate']};
			}
			for (const x of timeoutTop) {
				const k = `${x.unitType}:${x.unitValue}`;
				if (!merged[k]) {
					merged[k] = {unitType: x.unitType, unitValue: x.unitValue, reasons: []};
				}
				if (!merged[k].reasons.includes('high_timeout_rate')) {
					merged[k].reasons.push('high_timeout_rate');
				}
			}
			for (const x of rtTop) {
				const k = `${x.unitType}:${x.unitValue}`;
				if (!merged[k]) {
					merged[k] = {unitType: x.unitType, unitValue: x.unitValue, reasons: []};
				}
				if (!merged[k].reasons.includes('high_rt')) {
					merged[k].reasons.push('high_rt');
				}
			}
			return {
				weakUnits: Object.values(merged),
				byReason: {highErrorRate: errorTop, highTimeoutRate: timeoutTop, highRt: rtTop}
			};
		},

		async clearDatabase() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.exportStatusText = '清空失败：IndexedDB 不可用';
				return;
			}
			try {
				await this.storage.clearAll();
				this.recentSessionsByMode = {char: [], code: []};
				this.selectedSessionIdByMode = {char: '', code: ''};
				this.panelFromStorageByMode = {char: null, code: null};
				this.charactersCount = 0;
				this.mappingsCharCount = 0;
				this.mappingsWordCount = 0;
				this.availableTags = [];
				this.selectedTags = [];
				this.generatedUnitList = [];
				this.generatedUnitPreviewText = '';
				this.weakUnitsPreviewText = '';
				this.codeUnitList = [];
				this.mappingCacheByChar = {};
				this.mappingCacheReady = false;
				this.unitStatsById = {};
				this.exportStatusText = '已清空数据库';
			} catch (e) {
				this.exportStatusText = '清空失败';
			}
		},

		async runS04SelfTest() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.selfTestStatusText = '自检失败：IndexedDB 不可用';
				if (typeof fetch === 'function') {
					try {
						await fetch('/api/health?selftest=s04&ok=0&error=idb_unavailable', {method: 'GET', cache: 'no-store'});
					} catch (e) {
					}
				}
				return;
			}
			const mode = normalizeMode(this.mode);
			const sessionId = `s_s04test_${Date.now()}_${Math.random().toString(16).slice(2)}`;
			const session = {id: sessionId, mode, startedAt: Date.now() - 3000, endedAt: Date.now()};
			const items = [
				{
					id: `i_${sessionId}_0`,
					sessionId,
					unitType: 'char',
					unitValue: '冰',
					orderIndex: 0,
					startedAt: session.startedAt,
					firstInputAt: session.startedAt + 100,
					endedAt: session.startedAt + 200,
					rtMs: 100,
					keystrokeCount: 2,
					result: 'correct',
					input: '冰'
				},
				{
					id: `i_${sessionId}_1`,
					sessionId,
					unitType: 'char',
					unitValue: '灯',
					orderIndex: 1,
					startedAt: session.startedAt + 300,
					firstInputAt: session.startedAt + 350,
					endedAt: session.startedAt + 500,
					rtMs: 50,
					keystrokeCount: 1,
					result: 'wrong',
					input: '错'
				},
				{
					id: `i_${sessionId}_2`,
					sessionId,
					unitType: 'char',
					unitValue: '。' ,
					orderIndex: 2,
					startedAt: session.startedAt + 600,
					firstInputAt: null,
					endedAt: session.startedAt + 1600,
					rtMs: null,
					keystrokeCount: 0,
					result: 'timeout',
					timeoutMs: 1000
				}
			];
			try {
				await this.storage.putSession(session);
				await this.storage.batchPutItems(items);
				const listed = await this.storage.listItemsBySessionId(sessionId);
				const metrics = computeSessionMetrics({session, items: listed});
				if (metrics.counts.attempted !== 3 || metrics.counts.correct !== 1 || metrics.counts.wrong !== 1 || metrics.counts.timeout !== 1) {
					throw new Error('metrics mismatch');
				}
				const exported = await this.storage.exportAll();
				const exportedSessions = (exported.sessions || []).filter(s => s.id === sessionId);
				const exportedItems = (exported.items || []).filter(i => i.sessionId === sessionId);
				if (exportedSessions.length !== 1 || exportedItems.length !== 3) {
					throw new Error('export mismatch');
				}
				await this.storage.deleteItemsBySessionId(sessionId);
				await this.storage.deleteSession(sessionId);
				await this.storage.importAll({sessions: exportedSessions, items: exportedItems});
				const listedAfterImport = await this.storage.listItemsBySessionId(sessionId);
				if (listedAfterImport.length !== 3) {
					throw new Error('import mismatch');
				}
				await this.storage.deleteItemsBySessionId(sessionId);
				await this.storage.deleteSession(sessionId);
				await this.refreshSessionsFromStorage();
				this.selfTestStatusText = '自检通过（写入/读取/导出/导入）';
				if (typeof fetch === 'function') {
					try {
						await fetch('/api/health?selftest=s04&ok=1', {method: 'GET', cache: 'no-store'});
					} catch (e) {
					}
				}
			} catch (e) {
				try {
					await this.storage.deleteItemsBySessionId(sessionId);
					await this.storage.deleteSession(sessionId);
				} catch (_) {
				}
				this.selfTestStatusText = '自检失败';
				const msg = typeof e?.message === 'string' && e.message ? e.message : 'unknown';
				if (typeof fetch === 'function') {
					try {
						await fetch(`/api/health?selftest=s04&ok=0&error=${encodeURIComponent(msg)}`, {method: 'GET', cache: 'no-store'});
					} catch (e) {
					}
				}
			}
		},

		async runS06SelfTest() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.timeoutSelfTestStatusText = '自检失败：IndexedDB 不可用';
				if (typeof fetch === 'function') {
					try {
						await fetch('/api/health?selftest=s06&ok=0&error=idb_unavailable', {method: 'GET', cache: 'no-store'});
					} catch (e) {
					}
				}
				return;
			}
			const testUnit = '龘';
			const id = unitStatId('char', testUnit);
			try {
				await this.storage.deleteUnitStats([id]);
			} catch (e) {
			}
			try {
				for (let i = 0; i < 10; i++) {
					const rtMs = 1000 + i * 100;
					this.upsertUnitStatFromItem({unitType: 'char', unitValue: testUnit, result: 'correct', rtMs});
				}
				await this.flushUnitStatsQueue();
				const stats = await this.storage.listAllUnitStats();
				const row = (stats || []).find(s => s && s.id === id);
				if (!row || row.p90RtMs !== 1800) {
					throw new Error('p90 mismatch');
				}
				await this.storage.batchPutSettings([
					{key: timeoutDefaultMsKey, value: 2000},
					{key: timeoutPersonalizedEnabledKey, value: true},
					{key: timeoutMinMsKey, value: 1500},
					{key: timeoutFactorKey, value: 1.5}
				]);
				await this.loadTimeoutSettings();
				const meta = this.getTimeoutMetaForItem({unitType: 'char', unitValue: testUnit});
				if (meta.timeoutMs !== 2700 || meta.source !== 'personalized') {
					throw new Error('timeout mismatch');
				}
				const item = {id: 'i_test', unitType: 'char', unitValue: testUnit, extra: {keep: 1}};
				this.applyTimeoutMetaToItem(item, meta);
				if (item.extra.keep !== 1 || item.extra.timeoutMs !== 2700 || item.extra.timeoutSource !== 'personalized') {
					throw new Error('item extra mismatch');
				}
				this.timeoutSelfTestStatusText = '自检通过（p90/个性化阈值/可复现记录）';
				if (typeof fetch === 'function') {
					try {
						await fetch('/api/health?selftest=s06&ok=1', {method: 'GET', cache: 'no-store'});
					} catch (e) {
					}
				}
			} catch (e) {
				this.timeoutSelfTestStatusText = '自检失败';
				const msg = typeof e?.message === 'string' && e.message ? e.message : 'unknown';
				if (typeof fetch === 'function') {
					try {
						await fetch(`/api/health?selftest=s06&ok=0&error=${encodeURIComponent(msg)}`, {method: 'GET', cache: 'no-store'});
					} catch (e) {
					}
				}
			} finally {
				try {
					await this.storage.deleteUnitStats([id]);
				} catch (e) {
				}
				if (this.unitStatsById && this.unitStatsById[id]) {
					delete this.unitStatsById[id];
				}
			}
		},

		async runS07SelfTest() {
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.s07SelfTestStatusText = 'S07 自检失败：IndexedDB 不可用';
				if (typeof fetch === 'function') {
					try {
						await fetch('/api/health?selftest=s07&ok=0&error=idb_unavailable', {method: 'GET', cache: 'no-store'});
					} catch (e) {
					}
				}
				return;
			}
			const testUnit = '龘';
			const id = unitStatId('char', testUnit);
			try {
				await this.storage.deleteUnitStats([id]);
			} catch (e) {
			}
			try {
				this.upsertUnitStatFromItem({unitType: 'char', unitValue: testUnit, result: 'wrong', rtMs: 200, timeoutMs: 1000});
				await this.flushUnitStatsQueue();
				const rows1 = await this.storage.listAllUnitStats();
				const s1 = (rows1 || []).find(r => r && r.id === id);
				if (!s1 || s1.repetitions !== 0 || s1.intervalDays !== 1) {
					throw new Error('srs wrong mismatch');
				}
				this.upsertUnitStatFromItem({unitType: 'char', unitValue: testUnit, result: 'correct', rtMs: 400, timeoutMs: 1000});
				await this.flushUnitStatsQueue();
				const rows2 = await this.storage.listAllUnitStats();
				const s2 = (rows2 || []).find(r => r && r.id === id);
				if (!s2 || s2.repetitions !== 1 || s2.intervalDays !== 1) {
					throw new Error('srs rep1 mismatch');
				}
				this.upsertUnitStatFromItem({unitType: 'char', unitValue: testUnit, result: 'correct', rtMs: 400, timeoutMs: 1000});
				await this.flushUnitStatsQueue();
				const rows3 = await this.storage.listAllUnitStats();
				const s3 = (rows3 || []).find(r => r && r.id === id);
				if (!s3 || s3.repetitions !== 2 || s3.intervalDays !== 6) {
					throw new Error('srs rep2 mismatch');
				}
				const plan = generateDailyPlan({dueUnits: [testUnit], weakUnits: [], newUnits: [], size: 1});
				const content = this.buildTextFromUnitList(plan.unitList);
				const cov = computeCoverage({requiredUnits: plan.unitList, content});
				if (cov.coverageRate !== 1) {
					throw new Error('coverage mismatch');
				}
				this.s07SelfTestStatusText = 'S07 自检通过（SRS/dueAt/计划/覆盖）';
				if (typeof fetch === 'function') {
					try {
						await fetch('/api/health?selftest=s07&ok=1', {method: 'GET', cache: 'no-store'});
					} catch (e) {
					}
				}
			} catch (e) {
				this.s07SelfTestStatusText = 'S07 自检失败';
				const msg = typeof e?.message === 'string' && e.message ? e.message : 'unknown';
				if (typeof fetch === 'function') {
					try {
						await fetch(`/api/health?selftest=s07&ok=0&error=${encodeURIComponent(msg)}`, {method: 'GET', cache: 'no-store'});
					} catch (e) {
					}
				}
			} finally {
				try {
					await this.storage.deleteUnitStats([id]);
				} catch (e) {
				}
				await this.loadUnitStatsCache();
			}
		},

		async runS10SelfTest() {
			this.s10SelfTestStatusText = 'S10 自检中...';
			if (!this.idbReady || this.useLegacyLocalStorage || !this.storage) {
				this.s10SelfTestStatusText = 'S10 自检失败：IndexedDB 不可用';
				return;
			}
			const perfNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
			const now = Date.now();
			const mode = normalizeMode(this.mode);
			const sessionId = `s_s10test_${now}_${Math.random().toString(16).slice(2)}`;
			const session = {id: sessionId, mode, planId: null, startedAt: now - 2000, endedAt: now - 1000};
			let tempDbName = null;
			let tempStorage = null;
			const items = [
				{
					id: `i_${sessionId}_0`,
					sessionId,
					unitType: 'char',
					unitValue: '冰',
					orderIndex: 0,
					startedAt: session.startedAt,
					firstInputAt: session.startedAt + 100,
					endedAt: session.startedAt + 200,
					rtMs: 100,
					keystrokeCount: 2,
					result: 'correct',
					input: '冰'
				},
				{
					id: `i_${sessionId}_1`,
					sessionId,
					unitType: 'char',
					unitValue: '灯',
					orderIndex: 1,
					startedAt: session.startedAt + 300,
					firstInputAt: session.startedAt + 350,
					endedAt: session.startedAt + 500,
					rtMs: 50,
					keystrokeCount: 1,
					result: 'wrong',
					input: '错'
				}
			];
			try {
				const t0 = perfNow();
				const cost = {totalMs: 0, storageMs: 0, exportMs: 0, importMs: 0, panelMs: 0};
				const tStorage0 = perfNow();
				await this.storage.putSession(session);
				await this.storage.batchPutItems(items);
				const listed = await this.storage.listItemsBySessionId(sessionId);
				cost.storageMs = Math.max(0, Math.round(perfNow() - tStorage0));
				const metrics = computeSessionMetrics({session, items: listed});
				if (metrics.counts.attempted !== 2 || metrics.counts.correct !== 1 || metrics.counts.wrong !== 1) {
					throw new Error('metrics mismatch');
				}

				const c1 = classifyCodeError({expected: 'abcd', inputNormalized: 'ab'});
				const c2 = classifyCodeError({expected: 'abcd', inputNormalized: 'abcdef'});
				const c3 = classifyCodeError({expected: 'abcd', inputNormalized: 'zzzz'});
				if (c1.errorType !== 'missing_keystrokes' || c2.errorType !== 'extra_keystrokes' || c3.errorType !== 'totally_wrong') {
					throw new Error('code classify mismatch');
				}

				const tExport0 = perfNow();
				const exported = await this.storage.exportAll();
				cost.exportMs = Math.max(0, Math.round(perfNow() - tExport0));
				if (!Array.isArray(exported?.sessions) || !exported.sessions.some(s => s && s.id === sessionId)) {
					throw new Error('export missing session');
				}
				if (!Array.isArray(exported?.items) || !exported.items.some(i => i && i.sessionId === sessionId)) {
					throw new Error('export missing items');
				}

				const tImport0 = perfNow();
				tempDbName = `86wubi_s10qa_${now}_${Math.random().toString(16).slice(2)}`;
				tempStorage = createStorage({dbName: tempDbName});
				await tempStorage.open();
				await tempStorage.importAll(exported);
				const x1 = await tempStorage.exportAll();
				if ((x1?.sessions || []).length !== (exported?.sessions || []).length || (x1?.items || []).length !== (exported?.items || []).length) {
					throw new Error('import/export roundtrip mismatch');
				}
				await tempStorage.clearAll();
				const x0 = await tempStorage.exportAll();
				if ((x0?.sessions || []).length !== 0 || (x0?.items || []).length !== 0) {
					throw new Error('clear mismatch');
				}
				await tempStorage.importAll(exported);
				const x2 = await tempStorage.exportAll();
				if ((x2?.sessions || []).length !== (exported?.sessions || []).length || (x2?.items || []).length !== (exported?.items || []).length) {
					throw new Error('clear+import mismatch');
				}
				cost.importMs = Math.max(0, Math.round(perfNow() - tImport0));

				await tempStorage.clearAll();
				const trendNow = Date.now();
				const todayStart = startOfLocalDayMs(trendNow);
				const trendSessions = [];
				const trendItems = [];
				for (let i = 0; i < 7; i++) {
					const dayStart = todayStart - i * 86400000;
					const sid = `s_s10trend_${now}_${i}_${Math.random().toString(16).slice(2)}`;
					const startedAt = dayStart + 1000;
					const endedAt = startedAt + 60000;
					trendSessions.push({id: sid, mode, planId: null, startedAt, endedAt});
					trendItems.push({
						id: `i_${sid}_0`,
						sessionId: sid,
						unitType: 'char',
						unitValue: '冰',
						orderIndex: 0,
						startedAt,
						firstInputAt: startedAt + 100,
						endedAt: startedAt + 200,
						rtMs: 100,
						keystrokeCount: 1,
						result: 'correct',
						input: '冰'
					});
				}
				await tempStorage.importAll({sessions: trendSessions, items: trendItems});
				const trendSessionsListed = await tempStorage.listSessions(500);
				const windowStart = todayStart - 6 * 86400000;
				const windowEnd = todayStart + 86400000;
				const pickedTrendSessions = (trendSessionsListed || []).filter(s => normalizeMode(s?.mode) === mode && typeof s?.startedAt === 'number' && s.startedAt >= windowStart && s.startedAt < windowEnd);
				const dayMap = {};
				const dayOrder = [];
				for (let i = 0; i < 7; i++) {
					const dayStartMs = windowStart + i * 86400000;
					const key = dateKeyLocal(dayStartMs);
					dayOrder.push(key);
					dayMap[key] = {attempted: 0, correct: 0, timeout: 0, durationMinutes: 0};
				}
				for (const s of pickedTrendSessions) {
					const key = dateKeyLocal(s.startedAt);
					const acc = dayMap[key];
					if (!acc) continue;
					const endedAt = typeof s.endedAt === 'number' && Number.isFinite(s.endedAt) ? s.endedAt : s.startedAt;
					acc.durationMinutes += Math.max(0.001, (Math.max(endedAt, s.startedAt) - s.startedAt) / 60000);
					const list = await tempStorage.listItemsBySessionId(s.id);
					for (const it of list || []) {
						if (!it || it.result === 'skip') continue;
						acc.attempted += 1;
						if (it.result === 'correct') acc.correct += 1;
						if (it.result === 'timeout') acc.timeout += 1;
					}
				}
				for (const k of dayOrder) {
					const d = dayMap[k];
					if (!d || d.attempted !== 1 || d.correct !== 1 || d.timeout !== 0) {
						throw new Error('trend mismatch');
					}
					const cpm = d.correct / Math.max(0.001, d.durationMinutes);
					const acc = d.correct / d.attempted;
					const timeoutRate = d.timeout / d.attempted;
					if (Math.abs(cpm - 1) > 0.01 || acc !== 1 || timeoutRate !== 0) {
						throw new Error('trend metrics mismatch');
					}
				}

				await this.refreshSessionsFromStorage();
				const tPanel0 = perfNow();
				await this.loadPanelSessionFromStorage(mode, sessionId);
				cost.panelMs = Math.max(0, Math.round(perfNow() - tPanel0));

				await this.registerServiceWorker();
				if (typeof caches !== 'undefined' && typeof caches.keys === 'function' && typeof caches.open === 'function') {
					const keys = await caches.keys();
					const staticKey = (keys || []).find(k => typeof k === 'string' && k.startsWith('86wubi-static-')) || null;
					if (!staticKey) {
						throw new Error('sw cache missing');
					}
					const cache = await caches.open(staticKey);
					const hitIndex = await cache.match('./index.html');
					const hitScript = await cache.match('./script.js');
					if (!hitIndex || !hitScript) {
						throw new Error('sw precache missing');
					}
				}
				await this.checkLocalAiHealth();
				if (this.aiDeepseekProxyAvailable) {
					await this.generateTextViaLocalServer({
						mode: 'char',
						strategy: 'polish',
						topic: '生活',
						length: 200,
						difficulty: {punctuationDensity: 'low', wordRatio: 0.2},
						constraints: {requiredUnits: [{type: 'char', value: '冰'}, {type: 'char', value: '灯'}], coverageRequired: true},
						seedText: '冰灯'
					});
				}

				const savedAiAvailable = this.aiDeepseekProxyAvailable;
				const savedAiEntryVisible = this.aiEntryVisible;
				const savedAiGenerateStatusText = this.aiGenerateStatusText;
				this.aiDeepseekProxyAvailable = false;
				this.aiEntryVisible = false;
				await this.generateAiTextForTodayPlan();
				if (this.aiGenerateStatusText !== '生成失败：AI 不可用') {
					throw new Error('ai unavailable mismatch');
				}
				this.aiDeepseekProxyAvailable = savedAiAvailable;
				this.aiEntryVisible = savedAiEntryVisible;
				this.aiGenerateStatusText = savedAiGenerateStatusText;

				await this.refreshS09Progress();

				const t1 = perfNow();
				cost.totalMs = Math.max(0, Math.round(t1 - t0));
				this.s10SelfTestStatusText = `S10 自检通过（存储/指标/趋势/导入导出/面板/错误分类/AI/SW/S09），耗时 ${cost.totalMs}ms（写读 ${cost.storageMs}ms，导出 ${cost.exportMs}ms，导入 ${cost.importMs}ms，面板 ${cost.panelMs}ms）`;
				if (typeof fetch === 'function') {
					try {
						const url = `/api/health?selftest=s10&ok=1&totalMs=${encodeURIComponent(String(cost.totalMs))}&panelMs=${encodeURIComponent(String(cost.panelMs))}`;
						await fetch(url, {method: 'GET', cache: 'no-store'});
					} catch (e) {
					}
				}
			} catch (e) {
				const msg = typeof e?.message === 'string' && e.message ? e.message : '未知错误';
				this.s10SelfTestStatusText = `S10 自检失败：${msg}`;
				if (typeof fetch === 'function') {
					try {
						const url = `/api/health?selftest=s10&ok=0&error=${encodeURIComponent(msg)}`;
						await fetch(url, {method: 'GET', cache: 'no-store'});
					} catch (e) {
					}
				}
			} finally {
				try {
					await this.storage.deleteItemsBySessionId(sessionId);
					await this.storage.deleteSession(sessionId);
				} catch (e) {
				}
				if (tempStorage) {
					try {
						tempStorage.close();
					} catch (e) {
					}
				}
				if (tempDbName && typeof indexedDB !== 'undefined' && typeof indexedDB.deleteDatabase === 'function') {
					await new Promise((resolve) => {
						const req = indexedDB.deleteDatabase(tempDbName);
						req.onsuccess = () => resolve();
						req.onerror = () => resolve();
						req.onblocked = () => resolve();
					});
				}
			}
		},

		initOfflineStatus() {
			const update = () => {
				this.isOffline = !navigator.onLine;
			};
			update();
			window.addEventListener('online', update);
			window.addEventListener('offline', update);
		},

		async registerServiceWorker() {
			if (!('serviceWorker' in navigator)) {
				this.swStatusText = 'SW 不支持';
				return;
			}
			try {
				const reg = await navigator.serviceWorker.register('./sw.js');
				this.swStatusText = reg && reg.active ? 'SW 已启用' : 'SW 注册成功';
			} catch (e) {
				this.swStatusText = 'SW 注册失败';
			}
		},

		async clearStaticCache() {
			if (!('caches' in window)) {
				return;
			}
			const keys = await caches.keys();
			await Promise.all(keys.filter(k => k.startsWith(staticCachePrefix)).map(k => caches.delete(k)));
			this.swStatusText = '已清理静态缓存';
		},

		async clearGifCache() {
			if (!('caches' in window)) {
				return;
			}
			const keys = await caches.keys();
			await Promise.all(keys.filter(k => k.startsWith(gifCachePrefix)).map(k => caches.delete(k)));
			this.swStatusText = '已清理拆字图缓存';
		},

		syncModeState() {
			this.session = this.sessionByMode[this.mode];
			this.items = this.itemsByMode[this.mode];
			this.lastSummary = this.lastSummaryByMode[this.mode];
			this.lastMetrics = this.lastMetricsByMode[this.mode];
			this.lastTopN = this.lastTopNByMode[this.mode];
		},

		onModeChanged() {
			this.mode = normalizeMode(this.mode);
			localStorage.setItem(modeStorageKey, this.mode);
			this.syncModeState();
			this.codeFeedback = '';
			if (this.mode === 'char') {
				setTimeout(() => moveInputBox(), 0);
			} else {
				setTimeout(() => {
					const el = document.getElementById('codeinput');
					if (el) {
						el.focus();
					}
				}, 0);
			}
			if (this.showMetricsPanel) {
				this.refreshPanelFromStorage();
			}
		},

		async startSession() {
			const mode = normalizeMode(this.mode);
			const planId = this.pendingPlanIdByMode?.[mode] || null;
			const session = {id: makeId('s'), mode, planId, startedAt: Date.now(), endedAt: null};
			if (this.pendingPlanIdByMode && Object.prototype.hasOwnProperty.call(this.pendingPlanIdByMode, mode)) {
				this.pendingPlanIdByMode[mode] = null;
			}
			this.sessionByMode[mode] = session;
			this.itemsByMode[mode] = [];
			this.lastSummaryByMode[mode] = null;
			this.lastMetricsByMode[mode] = null;
			this.lastTopNByMode[mode] = null;
			this.nextOrderIndexByMode[mode] = 0;
			this.currentItemByMode[mode] = null;
			if (this.timeoutTimerByMode[mode]) {
				clearTimeout(this.timeoutTimerByMode[mode]);
				this.timeoutTimerByMode[mode] = null;
			}
			this.persistSession(session);
			if (mode === 'code') {
				this.codeUnitIndex = 0;
				this.codeCharacter = this.getCodeUnitAtIndex(this.codeUnitIndex);
				this.codeInput = '';
				this.codeFeedback = '';
				if (this.codeUnitList && this.codeUnitList.length > 0 && Object.keys(this.mappingCacheByChar || {}).length === 0) {
					this.codeFeedback = '提示：未导入编码映射，可能导致部分字无编码';
				}
				this.showCodeHint = true;
				this.startCodeItem();
				setTimeout(() => {
					const el = document.getElementById('codeinput');
					if (el) {
						el.focus();
					}
				}, 0);
			} else {
				this.startCharItem();
				setTimeout(() => moveInputBox(), 0);
			}
			this.syncModeState();
		},

		async endSession() {
			const mode = normalizeMode(this.mode);
			const session = this.sessionByMode[mode];
			if (!session) {
				return;
			}
			session.endedAt = Date.now();
			if (this.timeoutTimerByMode[mode]) {
				clearTimeout(this.timeoutTimerByMode[mode]);
				this.timeoutTimerByMode[mode] = null;
			}
			this.currentItemByMode[mode] = null;
			const items = this.itemsByMode[mode] || [];
			const metrics = computeSessionMetrics({session, items});
			const topN = computeWeakTopN(items);
			this.lastSummaryByMode[mode] = {session, summary: metrics.counts};
			this.lastMetricsByMode[mode] = {session, metrics};
			this.lastTopNByMode[mode] = {session, topN};
			this.persistSession(session);
			await this.flushUnitStatsQueue();
			await this.flushPersistQueue();
			await this.refreshSessionsFromStorage();
			await this.generateS09PrescriptionFromSession({mode, session, items});
			await this.refreshS09Progress();
			this.sessionByMode[mode] = null;
			this.syncModeState();
		},

		getSessionStatusText() {
			const session = this.session;
			if (session) {
				return `会话进行中（${session.mode}），条目：${this.items.length}`;
			}
			if (this.lastSummary) {
				const {summary} = this.lastSummary;
				return `上次会话（${this.mode}），attempted：${summary.attempted}，correct：${summary.correct}，wrong：${summary.wrong}，timeout：${summary.timeout}`;
			}
			return '';
		},

		toggleMetricsPanel() {
			this.showMetricsPanel = !this.showMetricsPanel;
			if (this.showMetricsPanel) {
				this.refreshPanelFromStorage();
			}
		},

		getCurrentMetricsState() {
			const mode = normalizeMode(this.mode);
			const session = this.sessionByMode[mode];
			if (session) {
				const items = this.itemsByMode[mode] || [];
				const liveSession = {...session, endedAt: Date.now()};
				const metrics = computeSessionMetrics({session: liveSession, items});
				const topN = computeWeakTopN(items);
				return {session: liveSession, metrics, topN};
			}
			if (this.showMetricsPanel) {
				const p = this.panelFromStorageByMode[mode];
				if (p) {
					return p;
				}
			}
			const lastMetrics = this.lastMetricsByMode[mode];
			const lastTopN = this.lastTopNByMode[mode];
			if (!lastMetrics) {
				return null;
			}
			return {session: lastMetrics.session, metrics: lastMetrics.metrics, topN: lastTopN?.topN ?? computeWeakTopN(this.itemsByMode[mode] || [])};
		},

		getMetricsAttempted() {
			return this.getCurrentMetricsState()?.metrics?.counts?.attempted ?? 0;
		},
		getMetricsCorrect() {
			return this.getCurrentMetricsState()?.metrics?.counts?.correct ?? 0;
		},
		getMetricsWrong() {
			return this.getCurrentMetricsState()?.metrics?.counts?.wrong ?? 0;
		},
		getMetricsTimeout() {
			return this.getCurrentMetricsState()?.metrics?.counts?.timeout ?? 0;
		},
		getMetricsAccuracyText() {
			const v = this.getCurrentMetricsState()?.metrics?.accuracy ?? 0;
			return (v * 100).toFixed(2) + '%';
		},
		getMetricsCpmText() {
			const v = this.getCurrentMetricsState()?.metrics?.cpm ?? 0;
			return v.toFixed(2);
		},
		getMetricsKspcText() {
			const v = this.getCurrentMetricsState()?.metrics?.kspc ?? 0;
			return v.toFixed(2);
		},
		getMetricsAvgRtText() {
			const v = this.getCurrentMetricsState()?.metrics?.avgRtMs ?? 0;
			return Math.round(v).toString();
		},
		getMetricsTimeoutRateText() {
			const v = this.getCurrentMetricsState()?.metrics?.timeoutRate ?? 0;
			return (v * 100).toFixed(2) + '%';
		},
		getTopNErrorsText() {
			const top = this.getCurrentMetricsState()?.topN?.topErrors ?? [];
			return top.map(x => `${x.unitValue}:${x.errorCount}`).join('，');
		},
		getTopNTimeoutText() {
			const top = this.getCurrentMetricsState()?.topN?.topTimeout ?? [];
			return top.map(x => `${x.unitValue}:${x.timeoutCount}`).join('，');
		},
		getTopNRtText() {
			const top = this.getCurrentMetricsState()?.topN?.topRt ?? [];
			return top.map(x => `${x.unitValue}:${Math.round(x.avgRtMs)}`).join('，');
		},
		getTrend7dText() {
			const mode = normalizeMode(this.mode);
			const rows = this.trend7dRowsByMode?.[mode] || [];
			if (!rows || rows.length === 0) {
				return '';
			}
			const lines = ['date\tattempted\tcpm\tacc\ttimeout'];
			for (const r of rows) {
				const attempted = r?.counts?.attempted ?? 0;
				const cpm = r?.metrics?.cpm ?? 0;
				const acc = r?.metrics?.accuracy ?? 0;
				const tr = r?.metrics?.timeoutRate ?? 0;
				lines.push(`${r.dateKey}\t${attempted}\t${cpm.toFixed(2)}\t${(acc * 100).toFixed(2)}%\t${(tr * 100).toFixed(2)}%`);
			}
			return lines.join('\n');
		},

		nextOrderIndex() {
			const mode = normalizeMode(this.mode);
			const v = this.nextOrderIndexByMode[mode] || 0;
			this.nextOrderIndexByMode[mode] = v + 1;
			return v;
		},

		clearTimeoutTimer(mode) {
			if (this.timeoutTimerByMode[mode]) {
				clearTimeout(this.timeoutTimerByMode[mode]);
				this.timeoutTimerByMode[mode] = null;
			}
		},

		scheduleTimeout(mode, itemId) {
			this.clearTimeoutTimer(mode);
			const currentItem = this.currentItemByMode[mode];
			if (!currentItem || currentItem.id !== itemId) {
				return;
			}
			const meta = this.getTimeoutMetaForItem(currentItem);
			this.applyTimeoutMetaToItem(currentItem, meta);

			this.timeoutTimerByMode[mode] = setTimeout(() => {
				const session = this.sessionByMode[mode];
				const item = this.currentItemByMode[mode];
				if (!session || !item || item.id !== itemId || item.endedAt) {
					return;
				}
				item.endedAt = Date.now();
				item.result = 'timeout';
				item.rtMs = typeof item.firstInputAt === 'number'
					? item.firstInputAt - item.startedAt
					: null;
				this.itemsByMode[mode].push(item);
				this.persistItem(item);
				this.upsertUnitStatFromItem(item);
				this.currentItemByMode[mode] = null;
				if (mode === 'code') {
					this.codeFeedback = '超时';
					this.codeInput = '';
					this.codeUnitIndex += 1;
					this.codeCharacter = this.getCodeUnitAtIndex(this.codeUnitIndex);
					this.startCodeItem();
				} else {
					this.startCharItem();
				}
				this.syncModeState();
			}, meta.timeoutMs);
		},

		startCharItem() {
			const session = this.sessionByMode.char;
			if (!session) {
				return;
			}
			while (this.progress < this.target.length && isSpace(this.target[this.progress])) {
				this.progress += 1;
			}
			const expected = this.getCharacter();
			if (!expected) {
				return;
			}
			const item = {
				id: makeId('i'),
				sessionId: session.id,
				unitType: 'char',
				unitValue: expected,
				orderIndex: this.nextOrderIndex(),
				startedAt: Date.now(),
				firstInputAt: null,
				endedAt: null,
				rtMs: null,
				keystrokeCount: 0,
				result: null
			};
			this.currentItemByMode.char = item;
			this.scheduleTimeout('char', item.id);
		},

		finishCurrentCharItem(result, input) {
			const item = this.currentItemByMode.char;
			if (!item || item.endedAt) {
				return;
			}
			item.endedAt = Date.now();
			item.result = result;
			item.input = input;
			item.rtMs = typeof item.firstInputAt === 'number'
				? item.firstInputAt - item.startedAt
				: null;
			this.itemsByMode.char.push(item);
			this.persistItem(item);
			this.upsertUnitStatFromItem(item);
			this.currentItemByMode.char = null;
			this.clearTimeoutTimer('char');
		},

		onCharKeyDown(event) {
			if (normalizeMode(this.mode) !== 'char') {
				return;
			}
			const session = this.sessionByMode.char;
			if (!session) {
				return;
			}
			let item = this.currentItemByMode.char;
			if (!item) {
				this.startCharItem();
				item = this.currentItemByMode.char;
			}
			if (!item) {
				return;
			}
			const key = event?.key;
			if (key === 'Shift' || key === 'Alt' || key === 'Control' || key === 'Meta') {
				return;
			}
			item.keystrokeCount = (item.keystrokeCount ?? 0) + 1;
			if (item.firstInputAt === null) {
				item.firstInputAt = Date.now();
			}
		},

		startCodeItem() {
			const session = this.sessionByMode.code;
			if (!session) {
				return;
			}
			for (let guard = 0; guard < 20; guard++) {
				const ch = this.codeCharacter;
				if (!ch) {
					return;
				}
				const expected = this.getExpectedCodeByChar(ch);
				if (!expected) {
					const skipped = {
						id: makeId('i'),
						sessionId: session.id,
						unitType: 'char',
						unitValue: ch,
						orderIndex: this.nextOrderIndex(),
						startedAt: Date.now(),
						firstInputAt: null,
						endedAt: Date.now(),
						rtMs: null,
						keystrokeCount: 0,
						result: 'skip',
						expected: ''
					};
					this.itemsByMode.code.push(skipped);
					this.persistItem(skipped);
					this.codeFeedback = '该字无编码数据，已跳过';
					this.codeUnitIndex += 1;
					this.codeCharacter = this.getCodeUnitAtIndex(this.codeUnitIndex);
					continue;
				}
				const item = {
					id: makeId('i'),
					sessionId: session.id,
					unitType: 'char',
					unitValue: ch,
					orderIndex: this.nextOrderIndex(),
					startedAt: Date.now(),
					firstInputAt: null,
					endedAt: null,
					rtMs: null,
					keystrokeCount: 0,
					result: null,
					expected
				};
				this.currentItemByMode.code = item;
				this.scheduleTimeout('code', item.id);
				return;
			}
			this.codeFeedback = '连续跳过过多，请检查编码映射';
		},

		onCodeKeyDown(event) {
			if (normalizeMode(this.mode) !== 'code') {
				return;
			}
			const session = this.sessionByMode.code;
			if (!session) {
				return;
			}
			const item = this.currentItemByMode.code;
			if (!item) {
				return;
			}
			const key = event?.key;
			if (key === 'Shift' || key === 'Alt' || key === 'Control' || key === 'Meta') {
				return;
			}
			item.keystrokeCount = (item.keystrokeCount ?? 0) + 1;
			if (item.firstInputAt === null) {
				item.firstInputAt = Date.now();
			}
		},

		scheduleSaveCharProgress(progress) {
			if (this.useLegacyLocalStorage) {
				localStorage.setItem('progress', progress);
				return;
			}
			if (!this.idbReady || !this.storage) {
				return;
			}
			this.pendingCharProgress = progress;
			if (this.charProgressSaveTimer) {
				return;
			}
			this.charProgressSaveTimer = setTimeout(async () => {
				const v = this.pendingCharProgress;
				this.pendingCharProgress = null;
				this.charProgressSaveTimer = null;
				try {
					await this.storage.batchPutSettings([{key: charProgressKey, value: v}]);
				} catch (e) {
					this.persistStatusText = '进度保存失败';
				}
			}, 500);
		},

		scheduleSaveCharTarget() {
			if (this.useLegacyLocalStorage) {
				localStorage.setItem('target', this.target);
				return;
			}
			if (!this.idbReady || !this.storage) {
				return;
			}
			if (this.charTargetSaveTimer) {
				return;
			}
			this.charTargetSaveTimer = setTimeout(async () => {
				this.charTargetSaveTimer = null;
				try {
					await this.storage.putText({id: charTextId, title: '当前文本', content: this.target, source: 'user'});
				} catch (e) {
					this.persistStatusText = '文本保存失败';
				}
			}, 500);
		},

		async getText() {
			if (this.idbReady && !this.useLegacyLocalStorage && this.storage) {
				let content = await this.storage.getText(charTextId);
				if (!content) {
					const legacyTarget = localStorage.getItem('target');
					if (legacyTarget) {
						content = legacyTarget;
						await this.storage.putText({id: charTextId, title: '迁移文本', content, source: 'legacy'});
						localStorage.removeItem('target');
					} else {
						const resp = await fetch('text.txt');
						content = await resp.text();
						await this.storage.putText({id: charTextId, title: '内置文本', content, source: 'builtin'});
					}
				}
				this.target = content;
				const savedProgress = await this.storage.getSetting(charProgressKey);
				if (savedProgress !== null && Number.isFinite(Number(savedProgress))) {
					this.progress = Number(savedProgress);
				} else {
					const legacyProgressRaw = localStorage.getItem('progress');
					const legacyProgress = legacyProgressRaw ? Number(legacyProgressRaw) : 0;
					this.progress = Number.isFinite(legacyProgress) ? legacyProgress : 0;
				}
				setTimeout(() => moveInputBox(), 0);
				return;
			}
			const target = localStorage.getItem("target");
			if (target) {
				this.target = target;
				setTimeout(() => moveInputBox(), 0);
				return;
			}
			fetch('text.txt')
				.then(response => response.text())
				.then(text => {
					this.target = text;
					setTimeout(() => moveInputBox(), 0);
				});
		},

		getTargetDone() {
			let {target, progress} = this;
			return target.substring(0, progress);
		},

		getTargetTodo() {
			let {target, progress} = this;
			return target.substring(progress);
		},

		getCharacter() {
			return this.target[this.progress];
		},

		onTextChanged() {
			if (normalizeMode(this.mode) !== 'char') {
				return;
			}

			let {target, progress, inputtext} = this;
			if (!inputtext) {
				return;
			}

			if (progress >= target.length) {
				return;
			}

			const session = this.sessionByMode.char;
			for (let i = 0; i < inputtext.length; i++) {
				const ch = inputtext[i];
				if (ch === '\n') {
					continue;
				}
				while (progress < target.length && isSpace(target[progress])) {
					progress += 1;
				}
				if (progress >= target.length) {
					break;
				}
				const expected = target[progress];
				if (session && !this.currentItemByMode.char) {
					this.startCharItem();
				}
				const item = this.currentItemByMode.char;
				if (item && item.firstInputAt === null) {
					item.firstInputAt = Date.now();
				}
				if (expected === ch) {
					if (session && item) {
						this.finishCurrentCharItem('correct', ch);
					}
					progress += 1;
					while (progress < target.length && isSpace(target[progress])) {
						progress += 1;
					}
					if (session && progress < target.length) {
						this.startCharItem();
					}
				} else {
					if (session && item) {
						this.finishCurrentCharItem('wrong', ch);
						this.startCharItem();
					}
				}
			}

			this.progress = progress;
			this.inputtext = '';
			moveInputBox();
			this.syncModeState();
			this.scheduleSaveCharProgress(progress);
		},

		resetProgress() {
			this.progress = 0;
			this.scheduleSaveCharProgress(0);
			setTimeout(() => this.onTextChanged(), 10);
		},

		toggleTextarea() {
			this.showTextarea = !this.showTextarea;
			if (!this.showTextarea) {
				this.scheduleSaveCharTarget();
			}
			triggerMoveInputBox();
		},

		getCodeCharacter() {
			return this.codeCharacter || '';
		},

		getExpectedCode() {
			const ch = this.codeCharacter;
			if (!ch) {
				return '';
			}
			return this.getExpectedCodeByChar(ch) || '';
		},

		getCodeProgressText() {
			const items = this.itemsByMode.code || [];
			const attempted = items.filter(i => i.result !== 'skip');
			const correct = attempted.filter(i => i.result === 'correct');
			const wrong = attempted.filter(i => i.result === 'wrong');
			const timeout = attempted.filter(i => i.result === 'timeout');
			return `${attempted.length}（正确 ${correct.length} / 错误 ${wrong.length} / 超时 ${timeout.length}）`;
		},

		toggleCodeHint() {
			this.showCodeHint = !this.showCodeHint;
		},

		onCodeInputChanged() {
			this.codeInput = normalizeCodeInput(this.codeInput);
		},

		onCodeSubmit() {
			const session = this.sessionByMode.code;
			if (!session) {
				this.codeFeedback = '请先开始训练';
				return;
			}
			const ch = this.codeCharacter;
			if (!ch) {
				this.codeFeedback = '无目标';
				return;
			}
			const input = normalizeCodeInput(this.codeInput);
			const item = this.currentItemByMode.code;
			if (!item) {
				this.codeFeedback = '无条目';
				return;
			}
			const expected = item.expected || '';
			const inputNormalized = input;
			const isCorrect = expected && inputNormalized === expected;
			item.endedAt = Date.now();
			item.inputNormalized = inputNormalized;
			item.rtMs = typeof item.firstInputAt === 'number'
				? item.firstInputAt - item.startedAt
				: null;
			if (isCorrect) {
				item.result = 'correct';
			} else {
				item.result = 'wrong';
				const {errorType, commonPrefixLen, firstDiffIndex} = classifyCodeError({expected, inputNormalized});
				item.errorType = errorType;
				item.commonPrefixLen = commonPrefixLen;
				item.firstDiffIndex = firstDiffIndex;
			}
			this.itemsByMode.code.push(item);
			this.persistItem(item);
			this.upsertUnitStatFromItem(item);
			this.currentItemByMode.code = null;
			this.clearTimeoutTimer('code');
			this.codeFeedback = isCorrect ? '正确' : `错误：${inputNormalized || '(空)'}`;
			this.codeInput = '';
			this.codeUnitIndex += 1;
			this.codeCharacter = this.getCodeUnitAtIndex(this.codeUnitIndex);
			this.startCodeItem();
			this.syncModeState();
		}
	};
}
