#include <unordered_map>
#include <unordered_set>
struct Limits {
    int size, start, goal, budget, dynamic, windows;
    double firstM, firstS, lastM, lastS, cap, deadline, upper, lambda;
};
struct Label {
    int arc,parent,link;
    double meters,seconds;
    bool dominated;
};
struct Stats {int labels, expansions, transitions, termination; double lower;};

// Arc occupancy is a list of directed fractions. The two terminal cuts have
// their own records. Window times are absolute seconds on the travel clock.
extern "C" __declspec(dllexport) int resources(const Limits* lim,const int* offsets,
    const int* neighbors,const unsigned char* usable,const double* meters,const double* seconds,
    const double* remainingWeight,const double* remainingTime,const int* spanOffsets,
    const double* spans,const double* windows,const long long* toNode,double departure,int* output,Stats* stats) {
    const auto& c=*lim;
    using Item=std::pair<double,int>;
    std::priority_queue<Item,std::vector<Item>,std::greater<Item>> queue;
    std::vector<Label> labels;
    std::vector<int> heads(c.size,-1);
    std::unordered_map<long long,double> bins;
    auto conflict=[&](int arc,double elapsed,double dt){
        if(!c.dynamic || dt==0) return false;
        for(int k=spanOffsets[arc];k<spanOffsets[arc+1];++k){
            double enter=departure+elapsed+dt*spans[2*k],leave=departure+elapsed+dt*spans[2*k+1];
            for(int w=0;w<c.windows;++w)
                if(std::max(enter,windows[2*w])<std::min(leave,windows[2*w+1])) return true;
        }
        return false;
    };
    auto push=[&](int arc,int parent,double m,double t,bool terminal){
        if(m>c.cap+1e-7 || t>c.deadline+1e-8) return;
        double bound=m;
        if(!terminal){
            if(t+remainingTime[arc]>c.deadline+1e-7) return;
            bound+=remainingWeight[arc]-c.lambda*(c.deadline-t);
            bound=std::max(bound,m);
            if(!std::isfinite(bound)) return;
        }
        if(bound>c.upper+1e-7) return;
        int link=-1;
        if(c.dynamic>=2 && !terminal){
            for(int j=parent;j>=0;j=labels[j].parent) if(toNode[labels[j].arc]==toNode[arc])return;
            long long bin=static_cast<long long>(t/(c.dynamic==2?4.0:17.0));
            long long key=bin*c.size+arc;
            auto found=bins.find(key);
            if(found!=bins.end() && found->second<=m)return;
            bins[key]=m;
        }
        if(!terminal && !c.dynamic){
            link=heads[arc];
            for(int j=link;j>=0;j=labels[j].link){
                auto &old=labels[j];
                if(old.dominated) continue;
                if(old.meters<=m && old.seconds<=t) return;
                if(m<=old.meters && t<=old.seconds) old.dominated=true;
            }
            heads[arc]=static_cast<int>(labels.size());
        }
        queue.emplace(bound,static_cast<int>(labels.size()));
        labels.push_back({arc,parent,link,m,t,false});
    };
    *stats={};
    if(!conflict(c.size,0,c.firstS))push(c.start,-1,c.firstM,c.firstS,false);
    while(!queue.empty()){
        auto [bound,id]=queue.top();queue.pop();
        const Label current=labels[id];
        if(current.dominated) continue;
        stats->lower=bound;stats->labels=static_cast<int>(labels.size());
        if(current.arc<0){
            stats->termination=1;
            int n=0;
            for(int j=current.parent;j>=0 && labels[j].parent>=0;j=labels[j].parent) {
                if(n>=c.size){stats->termination=2;return -1;}
                output[n++]=labels[j].arc;
            }
            std::reverse(output,output+n);return n;
        }
        if(stats->expansions>=c.budget){stats->termination=2;return -1;}
        ++stats->expansions;
        for(int k=offsets[current.arc];k<offsets[current.arc+1];++k){
            ++stats->transitions;
            int j=neighbors[k];bool goal=j==c.goal;
            if(c.dynamic==1){
                // A spliceable circuit can only waste distance or consume time.
                // Keep revisits required by a forbidden turn; they cannot be spliced.
                bool removable=false;
                for(int h=current.parent;h>=0 && !removable;h=labels[h].parent){
                    int prior=labels[h].arc;
                    if(toNode[prior]!=toNode[current.arc])continue;
                    for(int z=offsets[prior];z<offsets[prior+1];++z)
                        if(neighbors[z]==j){removable=true;break;}
                }
                if(removable)continue;
            }
            if(!goal && !usable[j])continue;
            double dt=goal?c.lastS:seconds[j/2];
            if(conflict(goal?c.size+1:j,current.seconds,dt))continue;
            push(goal?-1:j,id,current.meters+(goal?c.lastM:meters[j/2]),current.seconds+dt,goal);
            // Finishing on the first encounter with the destination is always
            // optional. A policy-blocked terminal cut cannot be bypassed by
            // traversing its full edge at that same instant.
        }
    }
    stats->termination=3;stats->lower=c.upper;stats->labels=static_cast<int>(labels.size());return -1;
}

