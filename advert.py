
import socket, time
from zeroconf import Zeroconf, ServiceInfo, IPVersion
ip = [a[4][0] for a in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)][0]
s = socket.socket(); s.bind(("0.0.0.0", 5000)); s.listen(5)
z = Zeroconf(ip_version=IPVersion.V4Only)
t = {"sf":"0x4","fv":"76400.10","am":"ShairportSync","vs":"105.1","tp":"TCP,UDP","vn":"65537","md":"0,1,2","ss":"16","sr":"44100","da":"true","sv":"false","et":"0,1","ek":"1","cn":"0,1","ch":"2","txtvers":"1","pw":"false"}
z.register_service(ServiceInfo("_raop._tcp.local.", "A6C3E0EFD0F8@Apollo._raop._tcp.local.", addresses=[socket.inet_aton(ip)], port=5000, properties=t, server="apollo.local."))
print("advertised", ip, flush=True)
while True:
    c, a = s.accept(); c.settimeout(5)
    try: print("CONNECT", a, c.recv(2000), flush=True)
    except Exception as e: print("CONNECT", a, repr(e), flush=True)
    c.close()
