// Exact shortest path on directed segment states. The caller handles terminal cuts.
#include <algorithm>
#include <cmath>
#include <limits>
#include <queue>
#include <utility>
#include <vector>

// Lower bounds after finishing each incoming arc. The reverse frontier starts
// at legal predecessors of the cut terminal, not at its far endpoint.
extern "C" __declspec(dllexport) void bounds(int size, const int* offsets, const int* before,
    const double* weight, const unsigned char* usable, int goal, double terminal, double* lower) {
    using Item=std::pair<double,int>;
    std::priority_queue<Item,std::vector<Item>,std::greater<Item>> queue;
    std::fill(lower,lower+size,std::numeric_limits<double>::infinity());
    for (int k=offsets[goal];k<offsets[goal+1];++k) {
        int i=before[k];
        if (usable[i]) { lower[i]=terminal; queue.emplace(terminal,i); }
    }
    while (!queue.empty()) {
        auto current=queue.top(); queue.pop();
        int j=current.second;
        if (current.first!=lower[j]) continue;
        double value=current.first+weight[j/2];
        for (int k=offsets[j];k<offsets[j+1];++k) {
            int i=before[k];
            if (usable[i] && value<lower[i]) { lower[i]=value; queue.emplace(value,i); }
        }
    }
}

extern "C" __declspec(dllexport) int shortest(
    int size, const int* offsets, const int* neighbors, const double* weight,
    const unsigned char* usable, int start, int goal, int* output) {
    using Item = std::pair<double,int>;
    std::priority_queue<Item,std::vector<Item>,std::greater<Item>> frontier;
    std::vector<double> cost(size,std::numeric_limits<double>::infinity());
    std::vector<int> previous(size,-1);
    cost[start]=0;
    frontier.emplace(0,start);
    while (!frontier.empty()) {
        auto current=frontier.top();
        frontier.pop();
        const int i=current.second;
        if (current.first!=cost[i]) continue;
        for (int k=offsets[i];k<offsets[i+1];++k) {
            const int j=neighbors[k];
            // All approaches to the same terminal pay the same partial-edge cost.
            if (j==goal) {
                int n=0;
                for (int a=i;a!=start;a=previous[a]) output[n++]=a;
                std::reverse(output,output+n);
                return n;
            }
            if (!usable[j]) continue;
            double next=cost[i]+weight[j/2];
            if (next<cost[j]) {
                previous[j]=i;
                cost[j]=next;
                frontier.emplace(next,j);
            }
        }
    }
    return -1;
}

#include "labels.inc"
#include "alternating_paths.inc"
