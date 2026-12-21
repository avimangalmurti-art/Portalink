import { sourceModule } from './source-module.mjs';

export const presentationAssetTypes = sourceModule('src/features/publishing/assetTypes.ts');
export const projectPresentation = sourceModule('src/features/publishing/projectPresentation.ts', { './assetTypes': presentationAssetTypes });
export const projectPresentationPages = sourceModule('src/features/projects/projectPresentationPages.ts', { '../publishing/projectPresentation': projectPresentation });
