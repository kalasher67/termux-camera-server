#!/data/data/com.termux/files/usr/bin/bash
# Показать адрес сервера в Wi-Fi сети

IP=""
# Node.js видит сеть даже там, где системные ip/ifconfig ограничены SELinux
if command -v node >/dev/null 2>&1; then
    IP="$(node -e 'const os=require("os");const ifs=os.networkInterfaces();const c=[];for(const n of Object.keys(ifs)){for(const i of ifs[n]||[]){if(i&&i.family==="IPv4"&&!i.internal)c.push({n:n,a:i.address});}}c.sort((a,b)=>(/^wlan/i.test(a.n)?0:1)-(/^wlan/i.test(b.n)?0:1));if(c[0])process.stdout.write(c[0].a);' 2>/dev/null)"
fi
if [ -z "$IP" ] && command -v ip >/dev/null 2>&1; then
    IP="$(ip -4 addr show wlan0 2>/dev/null | awk '/inet /{print $2; exit}' | cut -d/ -f1)"
fi
if [ -z "$IP" ] && command -v ifconfig >/dev/null 2>&1; then
    IP="$(ifconfig wlan0 2>/dev/null | awk '/inet /{print $2; exit}')"
fi

if [ -n "$IP" ]; then
    echo "http://$IP:3000"
else
    echo "http://localhost:3000"
fi
