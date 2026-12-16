/**
 * Python 调试协议的另一端：一段自包含的小脚本，由内置 Python 解释器在调试时执行。
 *
 * 它不用 pdb：pdb 和用户程序抢同一个 stdin，而算法题程序几乎都要读输入。
 * 这里用 sys.settrace 自己实现断点与单步，调试命令走独立的本地 TCP 连接，
 * 用户程序的 stdin / stdout / stderr 保持原样。
 *
 * 协议：每行一个 JSON。
 *   主进程 → 脚本：{"cmd":"init","breakpoints":[...]}、{"cmd":"setBreakpoints",...}、
 *                  {"cmd":"continue"|"next"|"step"|"out"}
 *   脚本 → 主进程：{"event":"stopped","reason":"breakpoint"|"step"|"entry","line":n,
 *                  "function":"...","locals":[{"name":"a","value":"3"}]}、{"event":"exited","code":n}
 */
export const PY_DEBUG_HARNESS = `import sys, os, json, socket, traceback


def main():
    port = int(sys.argv[1])
    target = os.path.abspath(sys.argv[2])
    sock = socket.create_connection(("127.0.0.1", port))
    reader = sock.makefile("r", encoding="utf-8", newline="\\n")

    def read_msg():
        line = reader.readline()
        if not line:
            raise SystemExit(0)
        return json.loads(line)

    def send(obj):
        sock.sendall((json.dumps(obj, ensure_ascii=False) + "\\n").encode("utf-8"))

    try:
        sys.stdout.reconfigure(line_buffering=True)
        sys.stderr.reconfigure(line_buffering=True)
    except Exception:
        pass

    config = read_msg()
    breakpoints = set(int(x) for x in (config.get("breakpoints") or []))
    state = {"mode": None, "depth": 0, "entry": len(breakpoints) == 0}

    def frame_depth(frame):
        d = 0
        f = frame
        while f is not None:
            d += 1
            f = f.f_back
        return d

    def fmt(value):
        try:
            text = repr(value)
        except Exception:
            text = "<无法显示>"
        if len(text) > 160:
            text = text[:157] + "..."
        return text

    def locals_of(frame):
        out = []
        for name, value in frame.f_locals.items():
            if name.startswith("__") and name.endswith("__"):
                continue
            out.append({"name": name, "value": fmt(value)})
            if len(out) >= 80:
                break
        return out

    def wait_command(frame, reason):
        send({
            "event": "stopped",
            "reason": reason,
            "line": frame.f_lineno,
            "function": frame.f_code.co_name,
            "locals": locals_of(frame),
        })
        state["mode"] = None
        while True:
            cmd = read_msg()
            kind = cmd.get("cmd")
            if kind == "setBreakpoints":
                breakpoints.clear()
                for item in cmd.get("lines") or []:
                    try:
                        breakpoints.add(int(item))
                    except Exception:
                        pass
            elif kind in ("continue", "next", "step", "out"):
                if kind != "continue":
                    state["mode"] = kind
                    state["depth"] = frame_depth(frame)
                return

    def local_trace(frame, event, arg):
        if frame.f_code.co_filename != target:
            return None
        if event != "line":
            return local_trace
        line = frame.f_lineno
        mode = state["mode"]
        depth = frame_depth(frame)
        if mode is None:
            if state["entry"] and frame.f_code.co_name == "<module>":
                state["entry"] = False
                wait_command(frame, "entry")
            elif line in breakpoints:
                wait_command(frame, "breakpoint")
        elif mode == "step":
            wait_command(frame, "step")
        elif mode == "next":
            if depth <= state["depth"]:
                wait_command(frame, "step")
            elif line in breakpoints:
                wait_command(frame, "breakpoint")
        elif mode == "out":
            if depth < state["depth"]:
                wait_command(frame, "step")
            elif line in breakpoints:
                wait_command(frame, "breakpoint")
        return local_trace

    def global_trace(frame, event, arg):
        if frame.f_code.co_filename == target:
            return local_trace
        return None

    code = 0
    try:
        with open(target, "rb") as handle:
            source = handle.read()
        compiled = compile(source, target, "exec")
    except SyntaxError:
        traceback.print_exc()
        send({"event": "exited", "code": 1})
        return 1

    sys.argv = [target]
    sys.path.insert(0, os.path.dirname(target))
    scope = {
        "__name__": "__main__",
        "__file__": target,
        "__package__": None,
        "__builtins__": __builtins__,
    }
    sys.settrace(global_trace)
    try:
        exec(compiled, scope)
    except SystemExit as exc:
        if exc.code is None:
            code = 0
        elif isinstance(exc.code, int):
            code = exc.code
        else:
            print(exc.code, file=sys.stderr)
            code = 1
    except BaseException:
        traceback.print_exc()
        code = 1
    finally:
        sys.settrace(None)
    try:
        send({"event": "exited", "code": code})
    except Exception:
        pass
    return code


if __name__ == "__main__":
    sys.exit(main())
`
