const hasMacCertificate = Boolean(process.env.CSC_LINK || process.env.CSC_NAME)

module.exports = {
  productionSourceMap: true,
  configureWebpack: {
    target: 'electron-renderer',
    experiments: {
      topLevelAwait: true,
    },
    node: {
      __filename: true,
      __dirname: true,
    },
    resolve: {
      alias: {
        vue$: 'vue/dist/vue.esm-bundler',
      },
    },
  },
  pluginOptions: {
    electronBuilder: {
      appId: 'com.sgtaziz.WebMessage',
      productName: 'WebMessage',
      outputDir: 'build',
      nodeIntegration: true,
      // preload: 'src/preload.js',
      builderOptions: {
        appId: 'com.sgtaziz.WebMessage',
        protocols: [
          {
            name: 'WebMessage',
            role: 'Viewer',
            schemes: ['webmessage'],
          },
        ],
        productName: 'WebMessage',
        // Everything is bundled by webpack, so don't ship node_modules a second time
        files: ['**', '!node_modules/**'],
        publish: ['github'],
        snap: {
          publish: ['github'],
        },
        artifactName: '${productName}-${version}-${os}-${arch}.${ext}',
        win: {
          icon: 'assets/icon.png',
          target: [{ target: 'nsis', arch: ['x64'] }],
        },
        mac: {
          icon: 'assets/icon.png',
          category: 'public.app-category.social-networking',
          // The zip is what the auto updater downloads, the dmg is for people
          target: [
            { target: 'dmg', arch: ['arm64', 'x64'] },
            { target: 'zip', arch: ['arm64', 'x64'] },
          ],
          // Without a Developer ID certificate, sign ad-hoc. Apple Silicon refuses to run unsigned apps.
          identity: hasMacCertificate ? undefined : '-',
          extendInfo: {
            NSLocalNetworkUsageDescription: 'WebMessage connects to your iPhone over your local network to send and receive messages.',
          },
        },
        linux: {
          icon: 'assets/icon.png',
        },
      },
    },
  },
}
