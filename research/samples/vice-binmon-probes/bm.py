import socket,struct,time,sys
s=socket.create_connection(("127.0.0.1",6512),timeout=5)
rid=[0]
def send(cmd,body=b""):
    rid[0]+=1
    s.sendall(struct.pack("<BBIIB",2,2,len(body),rid[0],cmd)+body); return rid[0]
buf=b""
def recv_until(want_id,limit=40):
    global buf
    out=[]
    for _ in range(limit):
        while len(buf)<12: buf+=s.recv(65536)
        stx,api,ln,rtype,err,r=struct.unpack("<BBIBBI",buf[:12])
        while len(buf)<12+ln: buf+=s.recv(65536)
        body=buf[12:12+ln]; buf=buf[12+ln:]
        out.append((hex(rtype),hex(err),hex(r),body))
        if r==want_id: return out
    return out

def show(name,cmd,body=b""):
    i=send(cmd,body); res=recv_until(i)
    for t,e,r,b in res: print(name,"type",t,"err",e,"id",r,"len",len(b),b[:48].hex())
show("cp_set",0x12,struct.pack("<HHBBBB",0x081c,0x081c,1,1,4,0))
show("exit",0xaa)
time.sleep(1)
for t,e,r,b in recv_until(-2,3): print("event",t,e,r,b[:40].hex())
show("regs",0x31,b"\x00")
show("step_over",0x71,b"\x01"+struct.pack("<H",1))
show("exec_until_ret",0x73)
show("display",0x84,b"\x01\x00")
show("quit",0xbb)
