import socket,struct,time
s=socket.create_connection(("127.0.0.1",6512),timeout=4)
rid=[100]; buf=b""
def send(cmd,body=b""):
    rid[0]+=1; s.sendall(struct.pack("<BBIIB",2,2,len(body),rid[0],cmd)+body); return rid[0]
def pump(want=None,limit=12):
    global buf; out=[]
    for _ in range(limit):
        try:
            while len(buf)<12: buf+=s.recv(65536)
        except TimeoutError: break
        stx,api,ln,rt,err,r=struct.unpack("<BBIBBI",buf[:12])
        while len(buf)<12+ln: buf+=s.recv(65536)
        b=buf[12:12+ln]; buf=buf[12+ln:]
        print("  <- type",hex(rt),"err",hex(err),"id",hex(r),"len",ln,b[:24].hex())
        if r==want: break
def cmd(name,c,body=b""):
    print(name); pump(send(c,body))
cmd("cp_set loop",0x12,struct.pack("<HHBBBB",0x0816,0x0816,1,1,4,0))
cmd("exit",0xaa)
print("waiting events"); pump(None,6)
cmd("step_over",0x71,b"\x01"+struct.pack("<H",1))
pump(None,4)
cmd("display",0x84,b"\x01\x00")
cmd("memget io bank",0x01,b"\x00"+struct.pack("<HH",0xd020,0xd021)+b"\x00"+struct.pack("<H",4))
cmd("quit",0xbb)
