import { defineConfig, type Options } from "tsup";
// API7 production artifact: see scripts/build/production-artifact.mjs.
import { productionArtifactConfig } from "../../../scripts/build/production-artifact.mjs";
import config from "./tsup.config";

export default defineConfig(
	productionArtifactConfig(
		config as Options,
		"@input/pen-autoformat",
	) as Options,
);
