(function() {
	// src/format.ts
	/**
	* How the meters write what they show: shares as percentages, amounts of memory and
	* rates of the network in the units a person reads them in.
	*/
	var UNITS = [
		"B",
		"K",
		"M",
		"G",
		"T"
	];
	/** A share from 0 to 1 as a whole percentage: `31%`. */
	function percent(share) {
		return `${Math.round(Math.min(Math.max(share, 0), 1) * 100)}%`;
	}
	/** An amount of bytes in the largest unit it is at least one of, as `11.2G`. */
	function bytes(count, suffix = "") {
		let value = Math.max(count, 0);
		let unit = 0;
		while (value >= 1024 && unit < UNITS.length - 1) {
			value /= 1024;
			unit += 1;
		}
		const digits = value >= 100 || unit === 0 ? 0 : 1;
		return `${value.toFixed(digits)}${UNITS[unit]}${suffix}`;
	}
	/** Memory used of the whole, as the meter shows it: `11.2 / 32G`. */
	function usedOfTotal(used, total) {
		const whole = bytes(total);
		const unit = whole.replace(/[\d.]/g, "");
		const part = used / 1024 ** UNITS.indexOf(unit);
		return `${part.toFixed(part >= 100 ? 0 : 1)} / ${whole}`;
	}
	/** A rate of the network in bytes a second, as `2.1 MB/s`. */
	function rate(bytesPerSecond) {
		let value = Math.max(bytesPerSecond, 0);
		const units = [
			"B/s",
			"KB/s",
			"MB/s",
			"GB/s"
		];
		let unit = 0;
		while (value >= 1e3 && unit < units.length - 1) {
			value /= 1e3;
			unit += 1;
		}
		return `${value.toFixed(value >= 100 || unit === 0 ? 0 : 1)} ${units[unit]}`;
	}
	// src/host.ts
	/** The meters, by the names of their status items, and what each reads. */
	var METERS = [
		"cpu",
		"memory",
		"gpu",
		"network"
	];
	/** How many readings each meter keeps for its line and its card. */
	var HISTORY = 30;
	function read(raw) {
		const every = typeof raw["rate"] === "number" && raw["rate"] > 0 ? raw["rate"] : 2;
		return {
			shown: METERS.filter((meter) => raw[meter] !== false),
			every: Math.round(every)
		};
	}
	/** The readings since the meters last changed, and the latest of each kind for the lines. */
	var pending = [];
	var history = {
		cpu: [],
		memory: [],
		gpu: [],
		network: []
	};
	var settings = {
		shown: METERS,
		every: 2
	};
	var subscription = null;
	function remember(kind, value) {
		const line = history[kind];
		line.push(value);
		while (line.length > HISTORY) line.shift();
		return [...line];
	}
	function average(values) {
		return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
	}
	/** The status values of the meters for the readings since they last changed. */
	function values(readings) {
		const shown = {};
		const cpus = readings.flatMap((sample) => sample.cpu === void 0 ? [] : [sample.cpu]);
		if (cpus.length > 0) {
			const cpu = average(cpus);
			const line = remember("cpu", cpu);
			shown.cpu = {
				value: cpu,
				text: percent(cpu),
				color: "color.accent",
				card: [{
					label: "Now",
					value: percent(cpu),
					points: line
				}, {
					label: "Highest lately",
					value: percent(Math.max(...line))
				}]
			};
		}
		const latest = readings.at(-1);
		if (latest?.memory !== void 0) {
			const { used, total } = latest.memory;
			const share = total > 0 ? used / total : 0;
			shown.memory = {
				value: share,
				text: usedOfTotal(used, total),
				color: "color.status.info",
				card: [
					{
						label: "Used",
						value: bytes(used),
						points: remember("memory", share)
					},
					{
						label: "Free",
						value: bytes(Math.max(total - used, 0))
					},
					{
						label: "Installed",
						value: bytes(total)
					}
				]
			};
		}
		if (latest?.gpu !== void 0) {
			const busy = readings.flatMap((sample) => sample.gpu?.state === "read" && sample.gpu.busy !== void 0 ? [sample.gpu.busy] : []);
			const memory = latest.gpu.memory;
			if (busy.length === 0) shown.gpu = {
				value: 0,
				text: "n/a",
				tooltip: "The graphics card cannot be read on this machine",
				color: "color.tab.purple"
			};
			else {
				const gpu = average(busy);
				const rows = [{
					label: "Busiest engine",
					value: percent(gpu),
					points: remember("gpu", gpu)
				}];
				if (memory !== void 0) rows.push({
					label: "Its memory",
					value: memory.total === void 0 ? bytes(memory.used) : usedOfTotal(memory.used, memory.total)
				});
				shown.gpu = {
					value: gpu,
					text: percent(gpu),
					color: "color.tab.purple",
					card: rows
				};
			}
		}
		const rates = readings.flatMap((sample) => sample.network ? [sample.network] : []);
		if (rates.length > 0) {
			const received = average(rates.map((one) => one.received));
			const sent = average(rates.map((one) => one.sent));
			const line = remember("network", received + sent);
			shown.network = {
				points: line,
				text: `↓ ${rate(received)}`,
				color: "color.tab.teal",
				card: [{
					label: "Down",
					value: rate(received),
					points: line
				}, {
					label: "Up",
					value: rate(sent)
				}]
			};
		}
		return shown;
	}
	function show(readings) {
		const shown = values(readings);
		for (const meter of METERS) {
			const value = shown[meter];
			if (value !== void 0) lume.status.set(meter, value).catch((error) => lume.log.warn(error));
		}
	}
	function heard(sample) {
		pending.push(sample);
		if (pending.length < settings.every) return;
		show(pending.splice(0));
	}
	/** Asks for the readings the meters on screen need, for as long as they are on screen. */
	function follow(next) {
		settings = next;
		pending.length = 0;
		subscription?.dispose();
		subscription = null;
		if (next.shown.length === 0) return;
		subscription = lume.metrics.subscribe(next.shown, heard, { while: next.shown });
	}
	lume.commands.register("refresh", async () => {
		const sample = await lume.metrics.snapshot();
		if (sample !== null) show([sample]);
		return sample !== null;
	});
	lume.settings.onChange((raw) => follow(read(raw)));
	lume.settings.get().then((raw) => follow(read(raw))).catch((error) => lume.log.error("the settings could not be read", error));
	lume.onDeactivate(() => subscription?.dispose());
})();

//# sourceMappingURL=host.js.map