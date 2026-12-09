const config = {
  appId: 'com.lucelynails.app',
  appName: 'Lucely Nails',
  webDir: 'dist',
  plugins: {
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_lucely',
      iconColor: '#C5A059',
    },
  },
};

export default config;
