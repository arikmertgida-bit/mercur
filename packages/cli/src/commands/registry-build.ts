import * as fs from "fs/promises";
import * as path from "path";
import { preFlightRegistryBuild } from "@/src/preflights/preflight-registry-build";
import { resolveRegistryItems } from "@/src/registry/utils";
import { registryItemSchema, registrySchema } from "@/src/registry/schema";
import * as ERRORS from "@/src/utils/errors";
import { getProjectInfo } from "@/src/utils/get-project-info";
import { handleCaughtError } from "@/src/utils/handle-error";
import { highlighter } from "@/src/utils/highlighter";
import { logger } from "@/src/utils/logger";
import { spinner } from "@/src/utils/spinner";
import { forEachInSequence, STEP } from "@/src/utils/sequential";
import { Command } from "commander";
import { z } from "zod";
import { REGISTRY_ITEM_SCHEMA_URL } from "../registry";
import { sendTelemetryEvent, showTelemetryNoticeIfNeeded } from "../telemetry";

export const buildOptionsSchema = z.object({
  cwd: z.string(),
  registryFile: z.string(),
  outputDir: z.string(),
  verbose: z.boolean().optional().default(false),
});

export const registryBuild = new Command()
  .name("registry:build")
  .description("builds the registry")
  .argument("[registry]", "path to registry.json file", "./registry.json")
  .option(
    "-o, --output <path>",
    "destination directory for json files",
    "./r"
  )
  .option(
    "-c, --cwd <cwd>",
    "the working directory. defaults to the current directory.",
    process.cwd()
  )
  .option("-v, --verbose", "verbose output")
  .action(async (registry: string, opts) => {
    await buildRegistry({
      cwd: path.resolve(opts.cwd),
      registryFile: registry,
      outputDir: opts.output,
      verbose: opts.verbose,
    });
  });

async function buildRegistry(opts: z.infer<typeof buildOptionsSchema>) {
  try {
    showTelemetryNoticeIfNeeded();
    const options = buildOptionsSchema.parse(opts);

    const [{ errors, resolvePaths, config }, projectInfo] = await Promise.all([
      preFlightRegistryBuild(options),
      getProjectInfo(options.cwd),
    ]);

    if (errors[ERRORS.MISSING_CONFIG] || !config || !projectInfo) {
      logger.error(
        `A ${highlighter.info(
          "blocks.json"
        )} file is required to build the registry. Run ${highlighter.info(
          "mercur init"
        )} to create one.`
      );
      logger.break();
      await sendTelemetryEvent({
        type: 'build',
        payload: {
          outcome: 'missing_config',
        }
      }, {
        cwd: options.cwd,
      })
      process.exit(1);
    }

    if (errors[ERRORS.BUILD_MISSING_REGISTRY_FILE] || !resolvePaths) {
      logger.error(
        `We could not find a registry file at ${highlighter.info(
          path.resolve(options.cwd, options.registryFile)
        )}.`
      );
      logger.break();
      await sendTelemetryEvent({
        type: 'build',
        payload: {
          outcome: 'missing_registry_file',
        }
      }, {
        cwd: options.cwd,
      })
      process.exit(1);
    }

    const content = await fs.readFile(resolvePaths.registryFile, "utf-8");
    const result = registrySchema.safeParse(JSON.parse(content));

    if (!result.success) {
      logger.error(
        `Invalid registry file found at ${highlighter.info(
          resolvePaths.registryFile
        )}.`
      );
      logger.break();
      process.exit(1);
    }

    const buildSpinner = spinner("Building registry...");

    // Recursively resolve the registry items.
    const resolvedRegistry = await resolveRegistryItems(
      result.data,
      config,
      projectInfo
    );

    // Loop through the registry items and remove duplicates files i.e same path.
    for (const registryItem of resolvedRegistry.items) {
      // Deduplicate files
      registryItem.files = registryItem.files?.filter(
        (file, index, self) =>
          index === self.findIndex((t) => t.path === file.path)
      );

      // Deduplicate dependencies
      if (registryItem.dependencies) {
        registryItem.dependencies = registryItem.dependencies.filter(
          (dep, index, self) => index === self.findIndex((d) => d === dep)
        );
      }
    }

    // One item at a time: the spinner names the item being built, and the
    // errors must follow the registry order.
    await forEachInSequence(resolvedRegistry.items, async (registryItem) => {
      if (!registryItem.files) {
        return STEP.continue;
      }

      buildSpinner.start(`Building ${registryItem.name}...`);

      // Add the schema to the registry item.
      registryItem["$schema"] =
        REGISTRY_ITEM_SCHEMA_URL;

      await forEachInSequence(registryItem.files, async (file) => {
        const srcDir = projectInfo.isSrcDir ? "src" : "";
        const absPath = path.resolve(resolvePaths.cwd, srcDir, file.path);
        try {
          const stat = await fs.stat(absPath);
          if (!stat.isFile()) {
            return STEP.continue;
          }
          file["content"] = await fs.readFile(absPath, "utf-8");
        } catch (err) {
          const message =
            err instanceof Error ? err.message : String(err);
          process.stderr.write(
            `Error reading file in registry build: ${absPath} ${message}\n`
          );
        }
        return STEP.continue;
      });

      const validationResult = registryItemSchema.safeParse(registryItem);
      if (!validationResult.success) {
        logger.error(
          `Invalid registry item found for ${highlighter.info(
            registryItem.name
          )}.`
        );
        return STEP.continue;
      }

      // Write the registry item to the output directory.
      await fs.writeFile(
        path.resolve(
          resolvePaths.outputDir,
          `${validationResult.data.name}.json`
        ),
        JSON.stringify(validationResult.data, null, 2)
      );
      return STEP.continue;
    });

    // Copy registry.json to the output directory.
    await fs.copyFile(
      resolvePaths.registryFile,
      path.resolve(resolvePaths.outputDir, "registry.json")
    );

    buildSpinner.succeed("Building registry.");

    if (options.verbose) {
      spinner(
        `The registry has ${highlighter.info(
          resolvedRegistry.items.length.toString()
        )} items:`
      ).succeed();
      for (const item of resolvedRegistry.items) {
        logger.log(`  - ${item.name}`);
        for (const file of item.files ?? []) {
          logger.log(`    - ${file.path}`);
        }
      }
    }

    await sendTelemetryEvent({
      type: 'build',
      payload: {
        outcome: 'success',
      }
    }, {
      cwd: options.cwd,
    })
  } catch (error) {
    logger.break();
    handleCaughtError(error);
  }
}

