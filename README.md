# Copilot LM API - PR Monitor

AI-powered PR/MR analysis using GitHub Copilot. Auto-analyzes pull requests, posts review comments, and optionally auto-merges based on AI score.

## Features

- 🤖 Automatic PR/MR analysis using GitHub Copilot's language model
- 💬 Auto-posts AI-generated review comments on pull requests
- 📊 AI-powered code quality scoring
- 🔄 Optional auto-merge based on AI review score
- 📈 Dashboard for monitoring PR analysis
- 🔧 Configurable review thresholds and behavior
- 🌐 Support for GitHub and GitLab repositories

## Requirements

- **VS Code**: Version 1.90.0 or higher
- **Node.js**: Version 16 or higher
- **npm**: Version 7 or higher
- **GitHub Copilot**: Extension installed and authenticated

## Installation

### Option 1: Install from VS Code Marketplace

1. Open VS Code
2. Go to Extensions (Ctrl+Shift+X / Cmd+Shift+X)
3. Search for "copilot-lm-api" or "PR Monitor"
4. Click Install
5. Reload VS Code if prompted

### Option 2: Manual Installation from Source

1. Clone the repository:
```bash
git clone https://github.com/Jalendar10/copliot_bypass_cli.git
cd copliot_bypass_cli
```

2. Install dependencies:
```bash
npm install
```

3. Compile the TypeScript code:
```bash
npm run compile
```

4. Package the extension:
```bash
npm run package
```

5. Install the `.vsix` file:
   - Open VS Code
   - Go to Extensions
   - Click on the three dots menu
   - Select "Install from VSIX..."
   - Choose the generated `.vsix` file

## Setup

### 1. Initial Configuration

After installation, open VS Code settings (Code → Preferences → Settings or Cmd+,):

- Search for "copilot-lm-api"
- Enable the extension by toggling settings as needed
- Configure your repository access tokens if needed

### 2. GitHub Setup

1. Ensure GitHub Copilot is installed and you're authenticated:
   - Go to Extensions and search for "GitHub Copilot"
   - Install and sign in with your GitHub account

2. Grant repository access:
   - The extension requires appropriate permissions to:
     - Read pull requests
     - Post comments on PRs
     - (Optional) Merge PRs if auto-merge is enabled

### 3. Repository Configuration

For each repository you want to monitor:

1. Configure your repository settings in VS Code workspace settings (`.vscode/settings.json`):

```json
{
  "copilot-lm-api.enabled": true,
  "copilot-lm-api.autoAnalyzePRs": true,
  "copilot-lm-api.scoreThreshold": 75,
  "copilot-lm-api.autoMerge": false
}
```

2. Available configuration options:
   - `scoreThreshold`: Minimum AI score (0-100) for auto-merge (default: 75)
   - `autoAnalyzePRs`: Automatically analyze new PRs (default: true)
   - `autoMerge`: Automatically merge PRs meeting threshold (default: false)
   - `apiProvider`: Choose between GitHub or GitLab (default: github)

### 4. Start the Server

1. Open the Command Palette (Cmd+Shift+P / Ctrl+Shift+P)
2. Run "Copilot API: Start LM Server"
3. The server will start and listen for PR changes
4. You can check the status with "Copilot API: Show Status"

### 5. View the Dashboard

1. Open the Command Palette (Cmd+Shift+P / Ctrl+Shift+P)
2. Run "PR Monitor: Open Dashboard"
3. Monitor active PR analyses and results

## Development

### Build

Compile TypeScript to JavaScript:
```bash
npm run compile
```

### Watch Mode

Auto-compile on file changes:
```bash
npm run watch
```

### Project Structure

```
src/
├── extension.ts          # Main VS Code extension entry point
├── server.ts             # LM analysis server
├── analysis/
│   └── lmAnalyzer.ts     # AI code review logic
├── api/
│   ├── githubClient.ts   # GitHub API integration
│   ├── gitlabClient.ts   # GitLab API integration
│   └── httpClient.ts     # HTTP utilities
├── config/
│   └── configManager.ts  # Configuration management
├── monitor/
│   └── pollManager.ts    # PR polling logic
├── storage/
│   └── storageManager.ts # Local data storage
├── types/
│   └── index.ts          # TypeScript type definitions
└── webview/
    ├── dashboardPanel.ts # Dashboard UI
    └── webviewContent.ts # Dashboard HTML/CSS
```

## Commands

| Command | Description |
|---------|-------------|
| `Copilot API: Start LM Server` | Start the language model analysis server |
| `Copilot API: Stop LM Server` | Stop the running server |
| `Copilot API: Show Status` | Display current server status |
| `PR Monitor: Open Dashboard` | Open the analysis dashboard |

## Troubleshooting

### Extension not activating
- Ensure VS Code version is 1.90.0 or higher
- Check that the extension is enabled in Settings
- Reload VS Code (Cmd+R / Ctrl+R)

### GitHub Copilot not responding
- Verify GitHub Copilot extension is installed and authenticated
- Check your GitHub account has active Copilot subscription
- Restart VS Code

### PRs not being analyzed
- Ensure "autoAnalyzePRs" is enabled in settings
- Check that the LM server is running
- Verify repository access tokens have correct permissions

### Dashboard not loading
- Clear VS Code cache: `rm -rf ~/.vscode` (macOS/Linux)
- Reinstall the extension
- Restart VS Code

## Contributing

Contributions are welcome! Please:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

This project is licensed under the MIT License - see the LICENSE file for details.

## Support

For issues and questions:
- GitHub Issues: https://github.com/Jalendar10/copliot_bypass_cli/issues
- GitHub Discussions: https://github.com/Jalendar10/copliot_bypass_cli/discussions

## Changelog

### Version 0.1.0
- Initial release
- GitHub and GitLab support
- Basic PR analysis and review
- Dashboard interface
- Configuration management
