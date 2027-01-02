import {defineConfig} from 'vite';

const target='http://127.0.0.1:8765';

export default defineConfig(({isSsrBuild})=>({
 build:isSsrBuild?{target:'node18',copyPublicDir:false}:undefined,
 server:{
  proxy:{
   '/api':{
    target,
    changeOrigin:true,
    configure(proxy){
     proxy.on('proxyReq',(upstream,request)=>{
      if(request.headers.origin===`http://${request.headers.host}`)upstream.setHeader('origin',target);
     });
    },
   },
  },
 },
}));
