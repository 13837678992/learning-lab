#pragma once
#include <cstddef>
namespace km {
class UartLine {
public:
    enum Result { Pending, Ready, Overflow, Skip };
    Result feed(unsigned char ch) {
        if (ch == '\n' && afterCr) { afterCr = false; return Skip; }
        afterCr = ch == '\r';
        if (ch == '\r' || ch == '\n') {
            if (exceeded) { reset(); return Overflow; }
            buffer[size] = 0;
            command = buffer;
            while (*command == ' ' || *command == '\t') ++command;
            while (size && (buffer[size - 1] == ' ' || buffer[size - 1] == '\t'))
                buffer[--size] = 0;
            size = 0;
            return Ready;
        }
        if (ch == 8 || ch == 127) {
            if (!exceeded && size) --size;
        } else if (!exceeded && ((ch >= 32 && ch < 127) || ch == '\t')) {
            if (size < sizeof buffer - 1) buffer[size++] = ch;
            else exceeded = true;
        }
        return Pending;
    }
    bool editing() const { return size || exceeded; }
    const char* text() const { return command; }
    void reset() { size = 0; exceeded = false; }
private:
    char buffer[96]{};
    const char* command = buffer;
    size_t size = 0;
    bool exceeded = false, afterCr = false;
};
}
