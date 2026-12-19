# \# Change Log

# 

# All notable changes to the "file-header-comments" extension are documented in this file.

# 

# The format follows \[Keep a Changelog](http://keepachangelog.com/).

# 

# \## \[0.1.0]

# 

# \### Added

# \- Commands: \*\*Update Summary for Current File\*\* and \*\*Choose Model\*\*.

# \- Settings: `yoCode.annotateOnSave`, `yoCode.scanOnStartup`, `yoCode.modelFamily`, `yoCode.maxSnippetChars`.

# \- Confirmation prompt before a manual workspace sync.

# \- Sync stops automatically after repeated model errors (quota, permissions, network).

# \- Skips generated files, lock files and source maps.

# \- Basic extension test (`src/test/extension.test.ts`).

# 

# \### Changed

# \- Settings are now under `yoCode.\*`.

# \- Workspace scan on startup is now off by default.

# \- Markdown files with front matter get the summary below the front matter.

# \- Disabled in untrusted workspaces.

# \- Updated tooling: VS Code API 1.150, TypeScript 6, ESLint 10.

# 

# \### Fixed

# \- Template strings and generics that stopped the original file compiling.

# \- The header finder could match code such as `const MARKER = '@file-summary:'` and delete it.

# \- Edits could land in the wrong place if you typed while the model was working.

# \- Files with unsaved changes were being auto-saved.

# \- A save made while a summary was in flight was ignored.

# 

# \## \[0.0.1]

# 

# \- Initial release

